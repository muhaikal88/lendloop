import type { Doc } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { type EventType, firstName } from "./domain";

/**
 * Record a domain event in the outbox (same transaction as the state change)
 * and schedule delivery to n8n. Only the fields the notification needs are included.
 */
export async function emitLoanEvent(
  ctx: MutationCtx,
  args: {
    type: EventType;
    loan: Doc<"loans">;
    tool: Doc<"tools">;
    recipient: Doc<"users">;
    recipientRole: "lender" | "borrower";
    actor: Doc<"users">;
  },
) {
  const { type, loan, tool, recipient, recipientRole, actor } = args;
  const now = Date.now();
  const eventId = crypto.randomUUID();
  const outboxId = await ctx.db.insert("outbox", {
    eventId,
    type,
    loanId: loan._id,
    payload: {
      eventId,
      type,
      occurredAt: new Date(now).toISOString(),
      loan: {
        id: loan._id,
        status: loan.status,
        startDate: loan.startDate,
        endDate: loan.endDate,
      },
      tool: { name: tool.name },
      recipient: {
        role: recipientRole,
        name: firstName(recipient.name),
        email: recipient.email,
      },
      actor: { name: firstName(actor.name) },
    },
    status: "pending",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { outboxId });
}
