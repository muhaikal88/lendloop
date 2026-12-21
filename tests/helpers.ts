/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

export const modules = import.meta.glob("../convex/**/*.ts");

export const people = {
  alice: { subject: "alice", tokenIdentifier: "test|alice", name: "Alice Lender", email: "alice@example.com" },
  bob: { subject: "bob", tokenIdentifier: "test|bob", name: "Bob Borrower", email: "bob@example.com" },
  carol: { subject: "carol", tokenIdentifier: "test|carol", name: "Carol Admin", email: "carol@example.com" },
};

export async function setup() {
  const t = convexTest(schema, modules);
  const alice = t.withIdentity(people.alice);
  const bob = t.withIdentity(people.bob);
  const carol = t.withIdentity(people.carol);
  const ids = {
    alice: await alice.mutation(api.users.store, {}),
    bob: await bob.mutation(api.users.store, {}),
    carol: await carol.mutation(api.users.store, {}),
  };
  await t.run((ctx) => ctx.db.patch(ids.carol, { role: "admin" }));
  return { t, alice, bob, carol, ids };
}

export const drill = {
  name: "Cordless drill",
  category: "power_tools" as const,
  condition: "good" as const,
  description: "18V, two batteries.",
};

/** Read the `code` of a ConvexError thrown by a function call. */
export async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    const data = (err as { data?: { code?: string } }).data;
    return data?.code ?? String(err);
  }
  return "NO_ERROR";
}
