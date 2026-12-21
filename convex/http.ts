import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { todayUtc } from "./lib/domain";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "./lib/hmac";

const MAX_BODY_BYTES = 16 * 1024;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/**
 * Wrap an n8n -> Convex endpoint: read the raw body once, verify the HMAC
 * signature and timestamp, then hand the parsed JSON to the handler.
 */
function signedEndpoint(
  handler: (ctx: ActionCtx, body: Record<string, unknown>) => Promise<Response>,
) {
  return httpAction(async (ctx, request) => {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json(413, { error: "payload too large" });
    const result = await verifySignature({
      secret: process.env.N8N_TO_CONVEX_SECRET,
      body: raw,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    if (!result.ok) {
      console.warn(`Rejected n8n call: ${result.reason}`);
      return json(401, { error: "invalid signature" });
    }
    let body: unknown;
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return json(400, { error: "expected a JSON object" });
    }
    return handler(ctx, body as Record<string, unknown>);
  });
}

const str = (value: unknown, max = 200) =>
  typeof value === "string" && value.length > 0 && value.length <= max ? value : undefined;

const http = httpRouter();

http.route({
  path: "/n8n/overdue-loans",
  method: "POST",
  handler: signedEndpoint(async (ctx) => {
    const today = todayUtc();
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json(200, { asOf: today, count: loans.length, loans });
  }),
});

http.route({
  path: "/n8n/activity",
  method: "POST",
  handler: signedEndpoint(async (ctx, body) => {
    const idempotencyKey = str(body.idempotencyKey);
    const loanId = str(body.loanId, 64);
    const kind = body.kind === "notification_sent" || body.kind === "reminder_sent" ? body.kind : undefined;
    const channel = str(body.channel, 40);
    const workflow = str(body.workflow, 120);
    if (!idempotencyKey || !loanId || !kind || !channel || !workflow) {
      return json(400, { error: "idempotencyKey, loanId, kind, channel and workflow are required" });
    }
    const result = await ctx.runMutation(internal.automation.recordActivity, {
      idempotencyKey,
      loanId,
      kind,
      channel,
      recipientRole:
        body.recipientRole === "lender" || body.recipientRole === "borrower" ? body.recipientRole : undefined,
      workflow,
      executionId: str(body.executionId, 64),
    });
    if (result.status === "invalid") return json(404, { error: "unknown loan" });
    return json(result.status === "created" ? 201 : 200, result);
  }),
});

http.route({
  path: "/n8n/failures",
  method: "POST",
  handler: signedEndpoint(async (ctx, body) => {
    const workflow = str(body.workflow, 120);
    const message = typeof body.message === "string" ? body.message.slice(0, 1000) : undefined;
    if (!workflow || !message) return json(400, { error: "workflow and message are required" });
    const executionId = str(body.executionId, 64);
    const result = await ctx.runMutation(internal.automation.recordFailure, {
      idempotencyKey: `failure:${workflow}:${executionId ?? crypto.randomUUID()}`,
      workflow,
      executionId,
      node: str(body.node, 120),
      message,
    });
    return json(result.status === "created" ? 201 : 200, result);
  }),
});

export default http;
