"use client";

import { SignInButton, useAuth } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@convex/lib/domain";
import { Button, Card, Empty } from "./ui";

export function PublicToolBoard() {
  const tools = useQuery(api.tools.publicList);
  const { isSignedIn } = useAuth();

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line px-6 py-5">
        <div>
          <h2 className="font-semibold">On the shelf right now</h2>
          <p className="text-sm text-muted">
            {tools === undefined ? "Loading…" : `${tools.length} ${tools.length === 1 ? "tool" : "tools"} listed by neighbors`}
          </p>
        </div>
        {isSignedIn ? (
          <Link href="/app">
            <Button>Go to the board</Button>
          </Link>
        ) : (
          <SignInButton mode="modal" forceRedirectUrl="/app">
            <Button>Sign in to lend or borrow</Button>
          </SignInButton>
        )}
      </div>

      {tools === undefined ? (
        <div className="h-48 animate-pulse bg-line/30" />
      ) : tools.length === 0 ? (
        <div className="p-6">
          <Empty>No tools listed yet. Be the first to lend one.</Empty>
        </div>
      ) : (
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool, i) => (
            <li
              key={`${tool.name}-${i}`}
              className="flex items-center justify-between gap-3 border-b border-line px-6 py-4 sm:[&:nth-child(odd)]:border-r lg:[&:nth-child(odd)]:border-r-0 lg:[&:not(:nth-child(3n))]:border-r"
            >
              <span className="font-medium">{tool.name}</span>
              <span className="text-xs text-muted">{CATEGORY_LABELS[tool.category]}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
