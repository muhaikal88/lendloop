import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { type Availability, todayUtc } from "./domain";

/** Approved, not yet returned loans of a tool. */
export async function activeLoans(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

export function availabilityOf(loans: Doc<"loans">[], today = todayUtc()): Availability {
  // A loan that started is "on loan" until it is marked returned, even past its end date.
  const current = loans.find((l) => l.startDate <= today);
  if (current) {
    return { state: "on_loan", until: current.endDate, overdue: current.endDate < today };
  }
  const next = loans
    .filter((l) => l.startDate > today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  return next ? { state: "reserved", from: next.startDate } : { state: "available" };
}
