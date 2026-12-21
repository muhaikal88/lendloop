import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { daysBetween, firstName, todayUtc } from "./lib/domain";
import { fail } from "./lib/errors";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signPayload } from "./lib/hmac";

export const MAX_DELIVERY_ATTEMPTS = 6;
const DELIVERY_TIMEOUT_MS = 10_000;

/** Exponential backoff: 10s, 20s, 40s, 80s, 160s (capped at 10 min). */
export function backoffMs(attempts: number) {
  return Math.min(10_000 * 2 ** (attempts - 1), 10 * 60_000);
}

// ---------------------------------------------------------------------------
// Outbox delivery: Convex -> n8n webhook (signed)
// ---------------------------------------------------------------------------

export const getOutbox = internalQuery({
  args: { outboxId: v.id("outbox") },
  handler: (ctx, { outboxId }) => ctx.db.get(outboxId),
});

export const deliver = internalAction({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const item = await ctx.runQuery(internal.automation.getOutbox, { outboxId });
    if (!item || item.status !== "pending") return;

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.CONVEX_TO_N8N_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.automation.recordAttempt, {
        outboxId,
        ok: false,
        error: "N8N_WEBHOOK_URL or CONVEX_TO_N8N_SECRET is not set",
      });
      return;
    }

    const body = JSON.stringify(item.payload);
    const { timestamp, signature } = await signPayload(secret, body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: signature,
          "x-lendloop-event-id": item.eventId,
        },
        body,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`n8n responded ${res.status}`);
      await ctx.runMutation(internal.automation.recordAttempt, { outboxId, ok: true });
    } catch (err) {
      const error = controller.signal.aborted
        ? `n8n did not respond within ${DELIVERY_TIMEOUT_MS / 1000}s`
        : err instanceof Error
          ? err.message
          : String(err);
      await ctx.runMutation(internal.automation.recordAttempt, {
        outboxId,
        ok: false,
        error: error.slice(0, 300),
      });
    } finally {
      clearTimeout(timer);
    }
  },
});

export const recordAttempt = internalMutation({
  args: { outboxId: v.id("outbox"), ok: v.boolean(), error: v.optional(v.string()) },
  handler: async (ctx, { outboxId, ok, error }) => {
    const item = await ctx.db.get(outboxId);
    if (!item || item.status !== "pending") return;
    const attempts = item.attempts + 1;
    const now = Date.now();
    if (ok) {
      await ctx.db.patch(outboxId, { status: "delivered", attempts, deliveredAt: now, updatedAt: now, lastError: undefined });
      return;
    }
    if (attempts >= MAX_DELIVERY_ATTEMPTS) {
      // Visible on the admin Automation tab; an admin can re-queue it.
      await ctx.db.patch(outboxId, { status: "failed", attempts, lastError: error, updatedAt: now });
      return;
    }
    await ctx.db.patch(outboxId, { attempts, lastError: error, updatedAt: now });
    await ctx.scheduler.runAfter(backoffMs(attempts), internal.automation.deliver, { outboxId });
  },
});

/** Admin: re-queue a delivery that exhausted its retries. */
export const retryDelivery = mutation({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    await requireAdmin(ctx);
    const item = await ctx.db.get(outboxId);
    if (!item) fail("NOT_FOUND", "Delivery not found.");
    if (item.status !== "failed") fail("CONFLICT", "Only failed deliveries can be retried.");
    await ctx.db.patch(outboxId, { status: "pending", attempts: 0, updatedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.automation.deliver, { outboxId });
  },
});

export const adminStatus = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const count = async (status: "pending" | "delivered" | "failed") =>
      (await ctx.db.query("outbox").withIndex("by_status", (q) => q.eq("status", status)).collect()).length;
    const failedDeliveries = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(20);
    const recent = await ctx.db.query("outbox").order("desc").take(15);
    const failures = await ctx.db.query("automationFailures").withIndex("by_time").order("desc").take(20);
    return {
      counts: {
        pending: await count("pending"),
        delivered: await count("delivered"),
        failed: await count("failed"),
      },
      recent: recent.map((o) => ({
        _id: o._id,
        type: o.type,
        status: o.status,
        attempts: o.attempts,
        lastError: o.lastError,
        toolName: o.payload.tool.name,
        createdAt: o.createdAt,
      })),
      failedDeliveries: failedDeliveries.map((o) => ({
        _id: o._id,
        type: o.type,
        attempts: o.attempts,
        lastError: o.lastError,
        toolName: o.payload.tool.name,
        createdAt: o.createdAt,
      })),
      workflowFailures: failures.map((f) => ({
        _id: f._id,
        workflow: f.workflow,
        node: f.node,
        message: f.message,
        executionId: f.executionId,
        occurredAt: f.occurredAt,
      })),
    };
  },
});

// ---------------------------------------------------------------------------
// Endpoints used by n8n (called from http.ts after signature verification)
// ---------------------------------------------------------------------------

/** Overdue loans that have not been reminded yet today. Minimal fields only. */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(500);
    const due = loans.filter((l) => !l.lastReminderAt || todayUtc(l.lastReminderAt) !== today);
    return await Promise.all(
      due.map(async (loan) => {
        const tool = await ctx.db.get(loan.toolId);
        const borrower = await ctx.db.get(loan.borrowerId);
        const lender = await ctx.db.get(loan.ownerId);
        return {
          loanId: loan._id,
          toolName: tool?.name ?? "a tool",
          dueDate: loan.endDate,
          daysOverdue: daysBetween(loan.endDate, today),
          borrower: { name: firstName(borrower?.name ?? ""), email: borrower?.email },
          lenderName: firstName(lender?.name ?? ""),
          remindersSent: loan.reminderCount ?? 0,
        };
      }),
    );
  },
});

export const recordActivity = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    kind: v.union(v.literal("notification_sent"), v.literal("reminder_sent")),
    channel: v.string(),
    recipientRole: v.optional(v.union(v.literal("lender"), v.literal("borrower"))),
    workflow: v.string(),
    executionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId) return { status: "invalid" as const };
    const loan = await ctx.db.get(loanId);
    if (!loan) return { status: "invalid" as const };

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return { status: "duplicate" as const, id: existing._id };

    const now = Date.now();
    const id = await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      loanId,
      kind: args.kind,
      channel: args.channel,
      recipientRole: args.recipientRole,
      workflow: args.workflow,
      executionId: args.executionId,
      occurredAt: now,
    });
    if (args.kind === "reminder_sent") {
      await ctx.db.patch(loanId, {
        reminderCount: (loan.reminderCount ?? 0) + 1,
        lastReminderAt: now,
      });
    }
    return { status: "created" as const, id };
  },
});

export const recordFailure = internalMutation({
  args: {
    idempotencyKey: v.string(),
    workflow: v.string(),
    executionId: v.optional(v.string()),
    node: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationFailures")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) return { status: "duplicate" as const };
    await ctx.db.insert("automationFailures", { ...args, occurredAt: Date.now() });
    return { status: "created" as const };
  },
});
