"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@convex/_generated/api";
import { Logo } from "./Logo";
import { Loading, cx } from "./ui";

const tabs = [
  { href: "/app", label: "Browse" },
  { href: "/app/listings", label: "My listings" },
  { href: "/app/requests", label: "My requests" },
  { href: "/app/incoming", label: "Incoming requests" },
];

/** Make sure the Clerk user has a row in Convex before member pages load. */
function useStoredUser() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const store = useMutation(api.users.store);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [stored, setStored] = useState(false);
  useEffect(() => {
    if (!isAuthenticated || stored) return;
    store({}).then(() => setStored(true));
  }, [isAuthenticated, stored, store]);
  return { ready: !isLoading && isAuthenticated && me != null, me };
}

export function MemberShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { ready, me } = useStoredUser();
  const allTabs = me?.role === "admin" ? [...tabs, { href: "/app/admin", label: "Admin" }] : tabs;

  return (
    <>
      <header className="border-b border-line bg-card/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <Logo />
          <div className="flex items-center gap-3">
            {me && (
              <span className="hidden text-sm text-muted sm:inline">
                {me.name}
                {me.role === "admin" && " · admin"}
              </span>
            )}
            <UserButton />
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3 [scrollbar-width:none]" aria-label="Sections">
          {allTabs.map((tab) => {
            const active = tab.href === "/app" ? pathname === "/app" : pathname.startsWith(tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "border-b-2 px-3 py-3 text-sm whitespace-nowrap transition-colors",
                  active ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink",
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8">{ready ? children : <Loading />}</main>
    </>
  );
}
