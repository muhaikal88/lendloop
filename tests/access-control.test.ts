import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { addDays, todayUtc } from "../convex/lib/domain";
import { drill, errorCode, setup } from "./helpers";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("public page data", () => {
  test("exposes tool name and category only", async () => {
    const { t, alice } = await setup();
    await alice.mutation(api.tools.create, drill);
    const list = await t.query(api.tools.publicList, {});
    expect(list).toEqual([{ name: "Cordless drill", category: "power_tools" }]);
  });

  test("member queries return null when signed out", async () => {
    const { t } = await setup();
    expect(await t.query(api.tools.list, {})).toBeNull();
    expect(await t.query(api.loans.myRequests, {})).toBeNull();
  });
});

describe("listings", () => {
  test("only the owner can edit or delete a listing", async () => {
    const { alice, bob } = await setup();
    const toolId = await alice.mutation(api.tools.create, drill);
    expect(await errorCode(bob.mutation(api.tools.update, { toolId, ...drill, name: "Mine now" }))).toBe("NOT_FOUND");
    expect(await errorCode(bob.mutation(api.tools.remove, { toolId }))).toBe("NOT_FOUND");
    await alice.mutation(api.tools.update, { toolId, ...drill, name: "Drill, 18V" });
    const mine = await alice.query(api.tools.mine, {});
    expect(mine?.[0].name).toBe("Drill, 18V");
  });

  test("input is validated on the server", async () => {
    const { alice } = await setup();
    expect(await errorCode(alice.mutation(api.tools.create, { ...drill, name: " " }))).toBe("INVALID");
    expect(
      await errorCode(alice.mutation(api.tools.create, { ...drill, description: "x".repeat(501) })),
    ).toBe("INVALID");
  });

  test("signed-out callers cannot create listings", async () => {
    const { t } = await setup();
    expect(await errorCode(t.mutation(api.tools.create, drill))).toBe("UNAUTHENTICATED");
  });
});

describe("admin role", () => {
  test("admin actions are rejected for normal users", async () => {
    const { alice, bob, ids } = await setup();
    const toolId = await alice.mutation(api.tools.create, drill);
    expect(await errorCode(bob.mutation(api.tools.adminRemove, { toolId }))).toBe("FORBIDDEN");
    expect(await errorCode(bob.mutation(api.users.setTrustedLender, { userId: ids.bob, trusted: true }))).toBe("FORBIDDEN");
    expect(await errorCode(bob.query(api.loans.adminAll, {}))).toBe("FORBIDDEN");
    expect(await errorCode(bob.query(api.automation.adminStatus, {}))).toBe("FORBIDDEN");
  });

  test("admin can remove any listing and mark trusted lenders", async () => {
    const { alice, bob, carol, ids } = await setup();
    const toolId = await alice.mutation(api.tools.create, drill);
    const start = addDays(todayUtc(), 1);
    await bob.mutation(api.loans.request, { toolId, startDate: start, endDate: start });

    await carol.mutation(api.users.setTrustedLender, { userId: ids.alice, trusted: true });
    const listed = await bob.query(api.tools.list, {});
    expect(listed?.[0].owner.trusted).toBe(true);

    await carol.mutation(api.tools.adminRemove, { toolId });
    expect(await bob.query(api.tools.list, {})).toEqual([]);
    // The open request on the removed tool is closed.
    const requests = await bob.query(api.loans.myRequests, {});
    expect(requests?.[0].status).toBe("cancelled");
  });
});

describe("borrowing", () => {
  test("full request -> approve -> return flow, with ownership checks", async () => {
    const { t, alice, bob, carol } = await setup();
    const toolId = await alice.mutation(api.tools.create, drill);
    const today = todayUtc();

    expect(await errorCode(alice.mutation(api.loans.request, { toolId, startDate: today, endDate: today }))).toBe("INVALID");
    const loanId = await bob.mutation(api.loans.request, { toolId, startDate: today, endDate: addDays(today, 2) });

    // Only the lender may decide; the borrower and a third member cannot.
    expect(await errorCode(bob.mutation(api.loans.decide, { loanId, decision: "approve" }))).toBe("NOT_FOUND");
    expect(await errorCode(carol.mutation(api.loans.decide, { loanId, decision: "approve" }))).toBe("NOT_FOUND");
    await alice.mutation(api.loans.decide, { loanId, decision: "approve" });

    // Overlapping dates are refused once a loan is approved.
    expect(
      await errorCode(carol.mutation(api.loans.request, { toolId, startDate: addDays(today, 1), endDate: addDays(today, 3) })),
    ).toBe("CONFLICT");

    const listed = await carol.query(api.tools.list, {});
    expect(listed?.[0].availability.state).toBe("on_loan");

    expect(await errorCode(bob.mutation(api.loans.markReturned, { loanId }))).toBe("NOT_FOUND");
    await alice.mutation(api.loans.markReturned, { loanId });
    expect((await carol.query(api.tools.list, {}))?.[0].availability.state).toBe("available");

    // Every state change produced one outbox event, addressed to the other party.
    const outbox = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(outbox.map((o) => [o.type, o.payload.recipient.role])).toEqual([
      ["request.created", "lender"],
      ["request.approved", "borrower"],
      ["loan.returned", "borrower"],
    ]);
    // Payloads carry first names only, no descriptions or ids of other users.
    expect(outbox[0].payload.recipient.name).toBe("Alice");
    expect(JSON.stringify(outbox[0].payload)).not.toContain("18V");
  });

  test("date rules", async () => {
    const { alice, bob } = await setup();
    const toolId = await alice.mutation(api.tools.create, drill);
    const today = todayUtc();
    const req = (startDate: string, endDate: string) =>
      errorCode(bob.mutation(api.loans.request, { toolId, startDate, endDate }));
    expect(await req(addDays(today, -1), today)).toBe("INVALID");
    expect(await req(addDays(today, 3), addDays(today, 1))).toBe("INVALID");
    expect(await req(today, addDays(today, 30))).toBe("INVALID");
    expect(await req("2026-02-30", "2026-03-01")).toBe("INVALID");
  });

  test("borrower can cancel only their own pending request", async () => {
    const { alice, bob, carol } = await setup();
    const toolId = await alice.mutation(api.tools.create, drill);
    const start = addDays(todayUtc(), 1);
    const loanId = await bob.mutation(api.loans.request, { toolId, startDate: start, endDate: start });
    expect(await errorCode(carol.mutation(api.loans.cancel, { loanId }))).toBe("NOT_FOUND");
    await bob.mutation(api.loans.cancel, { loanId });
    expect(await errorCode(alice.mutation(api.loans.decide, { loanId, decision: "approve" }))).toBe("CONFLICT");
  });

  test("a tool on loan cannot be deleted", async () => {
    const { alice, bob } = await setup();
    const toolId = await alice.mutation(api.tools.create, drill);
    const today = todayUtc();
    const loanId = await bob.mutation(api.loans.request, { toolId, startDate: today, endDate: today });
    await alice.mutation(api.loans.decide, { loanId, decision: "approve" });
    expect(await errorCode(alice.mutation(api.tools.remove, { toolId }))).toBe("CONFLICT");
  });
});
