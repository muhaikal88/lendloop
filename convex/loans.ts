import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { getViewer, requireAdmin, requireUser } from "./lib/auth";
import { activeLoans } from "./lib/availability";
import { LIMITS, addDays, daysBetween, firstName, isIsoDate, rangesOverlap, todayUtc } from "./lib/domain";
import { fail } from "./lib/errors";
import { emitLoanEvent } from "./lib/events";

/** Request to borrow someone else's tool for an inclusive date range. */
export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { toolId, startDate, endDate, note }) => {
    const viewer = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.status !== "active") fail("NOT_FOUND", "Listing not found.");
    if (tool.ownerId === viewer._id) fail("INVALID", "You can't borrow your own tool.");

    const today = todayUtc();
    if (!isIsoDate(startDate) || !isIsoDate(endDate)) fail("INVALID", "Pick valid dates.");
    if (startDate < today) fail("INVALID", "The start date can't be in the past.");
    if (endDate < startDate) fail("INVALID", "The end date must be on or after the start date.");
    if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
      fail("INVALID", `Loans can last at most ${LIMITS.maxLoanDays} days.`);
    }
    if (startDate > addDays(today, LIMITS.maxAdvanceDays)) {
      fail("INVALID", `Requests can start at most ${LIMITS.maxAdvanceDays} days ahead.`);
    }
    const cleanNote = note?.trim() || undefined;
    if (cleanNote && cleanNote.length > LIMITS.noteMax) {
      fail("INVALID", `Notes must be at most ${LIMITS.noteMax} characters.`);
    }

    const booked = await activeLoans(ctx, toolId);
    if (booked.some((l) => rangesOverlap(startDate, endDate, l.startDate, l.endDate))) {
      fail("CONFLICT", "The tool is already booked for some of those dates.");
    }
    const myPending = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .filter((q) => q.eq(q.field("borrowerId"), viewer._id))
      .first();
    if (myPending) fail("CONFLICT", "You already have a pending request for this tool.");

    const owner = await ctx.db.get(tool.ownerId);
    if (!owner) fail("NOT_FOUND", "Listing not found.");

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate,
      endDate,
      note: cleanNote,
      status: "pending",
      createdAt: Date.now(),
    });
    const loan = (await ctx.db.get(loanId))!;
    await emitLoanEvent(ctx, {
      type: "request.created",
      loan,
      tool,
      recipient: owner,
      recipientRole: "lender",
      actor: viewer,
    });
    return loanId;
  },
});

async function loadLoan(ctx: MutationCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get(loanId);
  if (!loan) fail("NOT_FOUND", "Request not found.");
  const tool = await ctx.db.get(loan.toolId);
  if (!tool) fail("NOT_FOUND", "Request not found.");
  return { loan, tool };
}

/** Lender approves or declines a pending request on their own tool. */
export const decide = mutation({
  args: { loanId: v.id("loans"), decision: v.union(v.literal("approve"), v.literal("decline")) },
  handler: async (ctx, { loanId, decision }) => {
    const viewer = await requireUser(ctx);
    const { loan, tool } = await loadLoan(ctx, loanId);
    if (loan.ownerId !== viewer._id) fail("NOT_FOUND", "Request not found.");
    if (loan.status !== "pending") fail("CONFLICT", "This request was already handled.");

    if (decision === "approve") {
      if (tool.status !== "active") fail("CONFLICT", "This listing is no longer active.");
      if (loan.endDate < todayUtc()) fail("CONFLICT", "The requested dates have already passed.");
      const booked = await activeLoans(ctx, loan.toolId);
      if (booked.some((l) => rangesOverlap(loan.startDate, loan.endDate, l.startDate, l.endDate))) {
        fail("CONFLICT", "Another approved loan overlaps these dates.");
      }
    }

    const status = decision === "approve" ? "approved" : "declined";
    await ctx.db.patch(loanId, { status, decidedAt: Date.now() });
    const borrower = await ctx.db.get(loan.borrowerId);
    if (borrower) {
      await emitLoanEvent(ctx, {
        type: decision === "approve" ? "request.approved" : "request.declined",
        loan: { ...loan, status },
        tool,
        recipient: borrower,
        recipientRole: "borrower",
        actor: viewer,
      });
    }
  },
});

/** Borrower withdraws their own pending request. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const { loan, tool } = await loadLoan(ctx, loanId);
    if (loan.borrowerId !== viewer._id) fail("NOT_FOUND", "Request not found.");
    if (loan.status !== "pending") fail("CONFLICT", "Only pending requests can be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    const owner = await ctx.db.get(loan.ownerId);
    if (owner) {
      await emitLoanEvent(ctx, {
        type: "request.cancelled",
        loan: { ...loan, status: "cancelled" },
        tool,
        recipient: owner,
        recipientRole: "lender",
        actor: viewer,
      });
    }
  },
});

/** Lender confirms the tool came back. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const { loan, tool } = await loadLoan(ctx, loanId);
    if (loan.ownerId !== viewer._id) fail("NOT_FOUND", "Request not found.");
    if (loan.status !== "approved") fail("CONFLICT", "Only approved loans can be marked returned.");
    if (loan.startDate > todayUtc()) fail("CONFLICT", "This loan hasn't started yet.");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    const borrower = await ctx.db.get(loan.borrowerId);
    if (borrower) {
      await emitLoanEvent(ctx, {
        type: "loan.returned",
        loan: { ...loan, status: "returned" },
        tool,
        recipient: borrower,
        recipientRole: "borrower",
        actor: viewer,
      });
    }
  },
});

async function recentActivity(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(3);
  return events.map((e) => ({
    kind: e.kind,
    channel: e.channel,
    recipientRole: e.recipientRole,
    occurredAt: e.occurredAt,
  }));
}

async function present(ctx: QueryCtx, loan: Doc<"loans">, today: string) {
  const tool = await ctx.db.get(loan.toolId);
  const owner = await ctx.db.get(loan.ownerId);
  const borrower = await ctx.db.get(loan.borrowerId);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    toolActive: tool?.status === "active",
    lender: firstName(owner?.name ?? ""),
    borrower: firstName(borrower?.name ?? ""),
    startDate: loan.startDate,
    endDate: loan.endDate,
    note: loan.note,
    status: loan.status,
    createdAt: loan.createdAt,
    overdue: loan.status === "approved" && loan.endDate < today,
    started: loan.startDate <= today,
    reminderCount: loan.reminderCount ?? 0,
    activity: await recentActivity(ctx, loan._id),
  };
}

/** Requests the viewer made as a borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .take(100);
    const today = todayUtc();
    return await Promise.all(loans.map((l) => present(ctx, l, today)));
  },
});

/** Requests on the viewer's tools. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(100);
    const today = todayUtc();
    return await Promise.all(loans.map((l) => present(ctx, l, today)));
  },
});

/** Every loan, for admins. */
export const adminAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(300);
    const today = todayUtc();
    return await Promise.all(loans.map((l) => present(ctx, l, today)));
  },
});
