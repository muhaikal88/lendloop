import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  vCategory,
  vCondition,
  vEventType,
  vLoanStatus,
  vRole,
} from "./lib/validators";

export default defineSchema({
  users: defineTable({
    // Clerk identity (issuer|subject). The only link between Clerk and our data.
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role: vRole,
    trustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: vCategory,
    condition: vCondition,
    description: v.string(),
    // deleted = removed by its owner, removed = taken down by an admin.
    status: v.union(v.literal("active"), v.literal("deleted"), v.literal("removed")),
    removedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_status_category", ["status", "category"])
    .index("by_owner", ["ownerId", "status"]),

  // A borrow request. It becomes a loan once the lender approves it.
  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
    status: vLoanStatus,
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    reminderCount: v.optional(v.number()),
    lastReminderAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Transactional outbox: written in the same mutation as the state change,
  // delivered to n8n by a scheduled action with retries.
  outbox: defineTable({
    eventId: v.string(),
    type: vEventType,
    loanId: v.id("loans"),
    payload: v.object({
      eventId: v.string(),
      type: vEventType,
      occurredAt: v.string(),
      loan: v.object({
        id: v.string(),
        status: vLoanStatus,
        startDate: v.string(),
        endDate: v.string(),
      }),
      tool: v.object({ name: v.string() }),
      recipient: v.object({
        role: v.union(v.literal("lender"), v.literal("borrower")),
        name: v.string(),
        email: v.optional(v.string()),
      }),
      actor: v.object({ name: v.string() }),
    }),
    status: v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed")),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    deliveredAt: v.optional(v.number()),
  })
    .index("by_status", ["status"])
    .index("by_event", ["eventId"])
    .index("by_loan", ["loanId"]),

  // Write-backs from n8n. idempotencyKey makes retries safe.
  automationEvents: defineTable({
    idempotencyKey: v.string(),
    loanId: v.id("loans"),
    kind: v.union(v.literal("notification_sent"), v.literal("reminder_sent")),
    channel: v.string(),
    recipientRole: v.optional(v.union(v.literal("lender"), v.literal("borrower"))),
    workflow: v.string(),
    executionId: v.optional(v.string()),
    occurredAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),

  // Failed n8n runs reported by the error workflow.
  automationFailures: defineTable({
    idempotencyKey: v.string(),
    workflow: v.string(),
    executionId: v.optional(v.string()),
    node: v.optional(v.string()),
    message: v.string(),
    occurredAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_time", ["occurredAt"]),
});
