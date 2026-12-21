import { v } from "convex/values";
import { CATEGORIES, CONDITIONS, EVENT_TYPES, LOAN_STATUSES } from "./domain";

const literals = <T extends string>(values: readonly T[]) =>
  v.union(...values.map((value) => v.literal(value)));

export const vCategory = literals(CATEGORIES);
export const vCondition = literals(CONDITIONS);
export const vLoanStatus = literals(LOAN_STATUSES);
export const vEventType = literals(EVENT_TYPES);
export const vRole = v.union(v.literal("admin"), v.literal("user"));
