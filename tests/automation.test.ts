import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { MAX_DELIVERY_ATTEMPTS } from "../convex/automation";
import { addDays, todayUtc } from "../convex/lib/domain";
import { signPayload, verifySignature } from "../convex/lib/hmac";
import { drill, setup } from "./helpers";

const N8N_SECRET = "convex-to-n8n-test-secret";
const CONVEX_SECRET = "n8n-to-convex-test-secret";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("N8N_WEBHOOK_URL", "http://n8n.test/webhook/lendloop-request-events");
  vi.stubEnv("CONVEX_TO_N8N_SECRET", N8N_SECRET);
  vi.stubEnv("N8N_TO_CONVEX_SECRET", CONVEX_SECRET);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function withRequest() {
  const ctx = await setup();
  const toolId = await ctx.alice.mutation(api.tools.create, drill);
  const start = addDays(todayUtc(), 1);
  const loanId = await ctx.bob.mutation(api.loans.request, { toolId, startDate: start, endDate: start });
  const outbox = await ctx.t.run((c) => c.db.query("outbox").first());
  return { ...ctx, toolId, loanId, outboxId: outbox!._id };
}

/** An approved loan whose end date is already in the past. */
async function withOverdueLoan() {
  const ctx = await setup();
  const toolId = await ctx.alice.mutation(api.tools.create, drill);
  const today = todayUtc();
  const loanId = await ctx.t.run((c) =>
    c.db.insert("loans", {
      toolId,
      ownerId: ctx.ids.alice,
      borrowerId: ctx.ids.bob,
      startDate: addDays(today, -5),
      endDate: addDays(today, -2),
      status: "approved",
      createdAt: Date.now(),
    }),
  );
  return { ...ctx, toolId, loanId };
}

async function signedFetch(t: Awaited<ReturnType<typeof setup>>["t"], path: string, body: unknown, secret = CONVEX_SECRET) {
  const raw = JSON.stringify(body);
  const { timestamp, signature } = await signPayload(secret, raw);
  return t.fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-lendloop-timestamp": timestamp, "x-lendloop-signature": signature },
    body: raw,
  });
}

describe("Convex -> n8n delivery", () => {
  test("signs the payload and marks the outbox row delivered", async () => {
    const { t, outboxId } = await withRequest();
    const fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await t.action(internal.automation.deliver, { outboxId });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    const verified = await verifySignature({
      secret: N8N_SECRET,
      body: init.body as string,
      timestamp: headers["x-lendloop-timestamp"],
      signature: headers["x-lendloop-signature"],
    });
    expect(verified).toEqual({ ok: true });
    const row = await t.run((c) => c.db.get(outboxId));
    expect(row?.status).toBe("delivered");
  });

  test("retries with backoff, then gives up and surfaces the failure", async () => {
    const { t, outboxId, carol } = await withRequest();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })));

    await t.action(internal.automation.deliver, { outboxId });
    expect((await t.run((c) => c.db.get(outboxId)))?.attempts).toBe(1);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const row = await t.run((c) => c.db.get(outboxId));
    expect(row?.status).toBe("failed");
    expect(row?.attempts).toBe(MAX_DELIVERY_ATTEMPTS);
    expect(row?.lastError).toContain("500");

    const status = await carol.query(api.automation.adminStatus, {});
    expect(status.counts.failed).toBe(1);

    // Admin re-queues it; this time n8n is up.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok", { status: 200 })));
    await carol.mutation(api.automation.retryDelivery, { outboxId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await t.run((c) => c.db.get(outboxId)))?.status).toBe("delivered");
  });
});

describe("n8n -> Convex endpoints", () => {
  test("reject unsigned, wrongly signed and stale requests", async () => {
    const { t } = await setup();
    const unsigned = await t.fetch("/n8n/overdue-loans", { method: "POST", body: "{}" });
    expect(unsigned.status).toBe(401);

    const wrongKey = await signedFetch(t, "/n8n/overdue-loans", {}, "not-the-secret");
    expect(wrongKey.status).toBe(401);

    const raw = "{}";
    const { timestamp, signature } = await signPayload(CONVEX_SECRET, raw, Date.now() - 10 * 60_000);
    const stale = await t.fetch("/n8n/overdue-loans", {
      method: "POST",
      headers: { "x-lendloop-timestamp": timestamp, "x-lendloop-signature": signature },
      body: raw,
    });
    expect(stale.status).toBe(401);

    // A valid signature over a different body is still rejected.
    const sig = await signPayload(CONVEX_SECRET, '{"a":1}');
    const tampered = await t.fetch("/n8n/overdue-loans", {
      method: "POST",
      headers: { "x-lendloop-timestamp": sig.timestamp, "x-lendloop-signature": sig.signature },
      body: '{"a":2}',
    });
    expect(tampered.status).toBe(401);
  });

  test("overdue endpoint returns minimal fields", async () => {
    const { t, loanId } = await withOverdueLoan();
    const res = await signedFetch(t, "/n8n/overdue-loans", {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.count).toBe(1);
    expect(body.loans[0]).toEqual({
      loanId,
      toolName: "Cordless drill",
      dueDate: addDays(todayUtc(), -2),
      daysOverdue: 2,
      borrower: { name: "Bob", email: "bob@example.com" },
      lenderName: "Alice",
      remindersSent: 0,
    });
  });

  test("reminder write-back is idempotent and hides the loan for the rest of the day", async () => {
    const { t, loanId, bob } = await withOverdueLoan();
    const writeBack = {
      idempotencyKey: `reminder:${loanId}:${todayUtc()}`,
      loanId,
      kind: "reminder_sent",
      channel: "mock",
      recipientRole: "borrower",
      workflow: "LendLoop - Overdue reminders",
      executionId: "42",
    };
    const first = await signedFetch(t, "/n8n/activity", writeBack);
    const retry = await signedFetch(t, "/n8n/activity", writeBack);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect((await retry.json()).status).toBe("duplicate");

    const events = await t.run((c) => c.db.query("automationEvents").collect());
    expect(events).toHaveLength(1);
    const loan = await t.run((c) => c.db.get(loanId));
    expect(loan?.reminderCount).toBe(1);

    const again = await (await signedFetch(t, "/n8n/overdue-loans", {})).json();
    expect(again.count).toBe(0);

    // The borrower sees the activity on their request.
    const mine = await bob.query(api.loans.myRequests, {});
    expect(mine?.[0].activity[0]).toMatchObject({ kind: "reminder_sent", recipientRole: "borrower" });
  });

  test("activity for an unknown loan is rejected", async () => {
    const { t } = await setup();
    const res = await signedFetch(t, "/n8n/activity", {
      idempotencyKey: "notify:x",
      loanId: "not-a-real-id",
      kind: "notification_sent",
      channel: "mock",
      workflow: "test",
    });
    expect(res.status).toBe(404);
  });

  test("workflow failures are recorded once per execution", async () => {
    const { t, carol } = await setup();
    const failure = { workflow: "LendLoop - Overdue reminders", executionId: "7", node: "Fetch overdue loans", message: "ECONNREFUSED" };
    expect((await signedFetch(t, "/n8n/failures", failure)).status).toBe(201);
    expect((await signedFetch(t, "/n8n/failures", failure)).status).toBe(200);
    const status = await carol.query(api.automation.adminStatus, {});
    expect(status.workflowFailures).toHaveLength(1);
  });
});
