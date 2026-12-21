import { ConvexError } from "convex/values";

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID"
  | "CONFLICT";

/** Errors the UI may show verbatim. Never include other users' data in the message. */
export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}
