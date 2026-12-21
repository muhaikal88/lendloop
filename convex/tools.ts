import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { getViewer, requireAdmin, requireUser } from "./lib/auth";
import { activeLoans, availabilityOf } from "./lib/availability";
import { LIMITS, todayUtc } from "./lib/domain";
import { fail } from "./lib/errors";
import { emitLoanEvent } from "./lib/events";
import { vCategory, vCondition } from "./lib/validators";

const toolFields = {
  name: v.string(),
  category: vCategory,
  condition: vCondition,
  description: v.string(),
};

function cleanToolInput(input: { name: string; description: string }) {
  const name = input.name.trim().replace(/\s+/g, " ");
  const description = input.description.trim();
  if (name.length < LIMITS.nameMin || name.length > LIMITS.nameMax) {
    fail("INVALID", `Name must be ${LIMITS.nameMin}-${LIMITS.nameMax} characters.`);
  }
  if (description.length > LIMITS.descriptionMax) {
    fail("INVALID", `Description must be at most ${LIMITS.descriptionMax} characters.`);
  }
  return { name, description };
}

/**
 * Public, unauthenticated list. Exposes name and category only:
 * no owner, no description, no ids.
 */
export const publicList = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .order("desc")
      .take(100);
    return tools.map((t) => ({ name: t.name, category: t.category }));
  },
});

/** All active tools with availability, for signed-in members. */
export const list = query({
  args: { category: v.optional(vCategory) },
  handler: async (ctx, { category }) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_status_category", (q) =>
            q.eq("status", "active").eq("category", category),
          )
          .order("desc")
          .take(200)
      : await ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("status", "active"))
          .order("desc")
          .take(200);

    const today = todayUtc();
    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        const loans = await activeLoans(ctx, tool._id);
        const myPending = await ctx.db
          .query("loans")
          .withIndex("by_tool", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
          .filter((q) => q.eq(q.field("borrowerId"), viewer._id))
          .first();
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          isMine: tool.ownerId === viewer._id,
          owner: { name: owner?.name.split(" ")[0] ?? "Neighbor", trusted: owner?.trustedLender ?? false },
          availability: availabilityOf(loans, today),
          bookedRanges: loans.map((l) => ({ startDate: l.startDate, endDate: l.endDate })),
          hasPendingRequest: myPending !== null,
        };
      }),
    );
  },
});

/** The viewer's own listings. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id).eq("status", "active"))
      .order("desc")
      .collect();
    return await Promise.all(
      tools.map(async (tool) => {
        const pending = await ctx.db
          .query("loans")
          .withIndex("by_tool", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
          .collect();
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          availability: availabilityOf(await activeLoans(ctx, tool._id)),
          pendingRequests: pending.length,
        };
      }),
    );
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    const { name, description } = cleanToolInput(args);
    const now = Date.now();
    return await ctx.db.insert("tools", {
      ownerId: viewer._id,
      name,
      description,
      category: args.category,
      condition: args.condition,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  },
});

async function requireOwnTool(ctx: MutationCtx, toolId: Doc<"tools">["_id"], viewer: Doc<"users">) {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.status !== "active") fail("NOT_FOUND", "Listing not found.");
  // Same message as "not found" so ids of other members' listings cannot be probed.
  if (tool.ownerId !== viewer._id) fail("NOT_FOUND", "Listing not found.");
  return tool;
}

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...args }) => {
    const viewer = await requireUser(ctx);
    await requireOwnTool(ctx, toolId, viewer);
    const { name, description } = cleanToolInput(args);
    await ctx.db.patch(toolId, {
      name,
      description,
      category: args.category,
      condition: args.condition,
      updatedAt: Date.now(),
    });
  },
});

/** Cancel open requests on a tool that is going away and tell the borrowers. */
async function closeOpenRequests(ctx: MutationCtx, tool: Doc<"tools">, actor: Doc<"users">) {
  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
    .collect();
  for (const loan of pending) {
    await ctx.db.patch(loan._id, { status: "cancelled", decidedAt: Date.now() });
    const borrower = await ctx.db.get(loan.borrowerId);
    if (borrower) {
      await emitLoanEvent(ctx, {
        type: "request.cancelled",
        loan: { ...loan, status: "cancelled" },
        tool,
        recipient: borrower,
        recipientRole: "borrower",
        actor,
      });
    }
  }
}

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const viewer = await requireUser(ctx);
    const tool = await requireOwnTool(ctx, toolId, viewer);
    const today = todayUtc();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "approved"))
      .collect();
    if (loans.some((l) => l.startDate <= today)) {
      fail("CONFLICT", "This tool is on loan. Mark it returned before deleting it.");
    }
    // Future approved bookings are cancelled too.
    for (const loan of loans) {
      await ctx.db.patch(loan._id, { status: "cancelled", decidedAt: Date.now() });
      const borrower = await ctx.db.get(loan.borrowerId);
      if (borrower) {
        await emitLoanEvent(ctx, {
          type: "request.cancelled",
          loan: { ...loan, status: "cancelled" },
          tool,
          recipient: borrower,
          recipientRole: "borrower",
          actor: viewer,
        });
      }
    }
    await closeOpenRequests(ctx, tool, viewer);
    await ctx.db.patch(toolId, { status: "deleted", updatedAt: Date.now() });
  },
});

/** Admin takedown of any listing. Loans already in progress stay visible so they can be closed. */
export const adminRemove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const admin = await requireAdmin(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.status !== "active") fail("NOT_FOUND", "Listing not found.");
    await closeOpenRequests(ctx, tool, admin);
    await ctx.db.patch(toolId, { status: "removed", removedBy: admin._id, updatedAt: Date.now() });
  },
});

export const adminList = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .order("desc")
      .take(500);
    return await Promise.all(
      tools.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          owner: owner ? { _id: owner._id, name: owner.name, trusted: owner.trustedLender } : null,
          createdAt: tool.createdAt,
        };
      }),
    );
  },
});
