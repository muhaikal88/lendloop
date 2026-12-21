import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import { addDays, todayUtc } from "./lib/domain";

/**
 * Demo data for local development. Internal: run from the CLI only.
 *   npx convex run seed:demo
 *   npx convex run seed:demo '{"borrowerEmail":"you@example.com"}'
 * With borrowerEmail, that (already signed-in) user gets an overdue loan,
 * so the reminder workflow has something to do for them.
 */
export const demo = internalMutation({
  args: { borrowerEmail: v.optional(v.string()) },
  handler: async (ctx, { borrowerEmail }) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", "demo|maya"))
      .unique();
    if (existing) return { status: "already seeded" };

    const now = Date.now();
    const neighbor = (key: string, name: string, trusted = false) =>
      ctx.db.insert("users", {
        tokenIdentifier: `demo|${key}`,
        name,
        email: `${key}@lendloop.invalid`,
        role: "user",
        trustedLender: trusted,
        createdAt: now,
      });
    const maya = await neighbor("maya", "Maya Okafor", true);
    const theo = await neighbor("theo", "Theo Lindqvist");
    const rosa = await neighbor("rosa", "Rosa Delgado", true);

    const tool = (
      ownerId: Id<"users">,
      name: string,
      category: "power_tools" | "hand_tools" | "garden" | "kitchen" | "camping" | "cleaning" | "sports" | "other",
      condition: "like_new" | "good" | "fair" | "worn",
      description: string,
    ) =>
      ctx.db.insert("tools", {
        ownerId,
        name,
        category,
        condition,
        description,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });

    const drill = await tool(maya, "Cordless drill", "power_tools", "good", "18V with two batteries and a bit set.");
    await tool(maya, "Pressure washer", "cleaning", "like_new", "Great for patios and bikes. Hose included.");
    const ladder = await tool(theo, "Extension ladder", "hand_tools", "fair", "6 m aluminium. Needs two people to carry.");
    await tool(theo, "Two-person tent", "camping", "good", "Packs small, survived one storm.");
    await tool(rosa, "Hedge trimmer", "garden", "good", "Electric, 50 cm blade.");
    await tool(rosa, "Stand mixer", "kitchen", "like_new", "With dough hook and whisk.");
    await tool(rosa, "Badminton set", "sports", "worn", "Four rackets, net and shuttles.");

    const today = todayUtc();
    // Theo is using Maya's drill right now.
    await ctx.db.insert("loans", {
      toolId: drill,
      ownerId: maya,
      borrowerId: theo,
      startDate: addDays(today, -1),
      endDate: addDays(today, 3),
      status: "approved",
      createdAt: now,
      decidedAt: now,
    });

    // An overdue loan for the reminder workflow.
    let borrower: Id<"users"> = rosa;
    if (borrowerEmail) {
      const user = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", borrowerEmail.toLowerCase()))
        .first();
      if (user) borrower = user._id;
    }
    await ctx.db.insert("loans", {
      toolId: ladder,
      ownerId: theo,
      borrowerId: borrower,
      startDate: addDays(today, -6),
      endDate: addDays(today, -2),
      status: "approved",
      createdAt: now,
      decidedAt: now,
    });
    return { status: "seeded" };
  },
});
