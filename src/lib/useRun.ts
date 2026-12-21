"use client";

import { useCallback, useState } from "react";
import { errorMessage } from "./errors";

/** Run an async action with a pending flag and a user-facing error message. */
export function useRun() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setPending(false);
    }
  }, []);
  return { run, pending, error, setError };
}
