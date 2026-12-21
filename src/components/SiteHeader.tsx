"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { Logo } from "./Logo";
import { Button } from "./ui";

export function SiteHeader() {
  const { isLoaded, isSignedIn } = useAuth();
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5">
      <Logo />
      <div className="flex h-10 items-center gap-3">
        {isLoaded && !isSignedIn && (
          <SignInButton mode="modal" forceRedirectUrl="/app">
            <Button variant="secondary">Sign in</Button>
          </SignInButton>
        )}
        {isLoaded && isSignedIn && (
          <>
            <Link href="/app" className="text-sm font-medium hover:text-moss">
              Open the board
            </Link>
            <UserButton />
          </>
        )}
      </div>
    </header>
  );
}
