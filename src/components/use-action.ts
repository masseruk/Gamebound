"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import type { Result } from "@/lib/action";

/** Runs a server action, tracking progress and the message to show if it is refused. */
export function useAction<I, T>(action: (input: I) => Promise<Result<T>>, options: { onDone?: (data: T) => void; success?: string; refresh?: boolean } = {}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ text: string; code?: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const router = useRouter();
  const { onDone, success, refresh = true } = options;
  const run = useCallback((input: I) => {
    setError(null); setDone(null);
    start(async () => {
      try {
        const r = await action(input);
        if (!r.ok) return setError({ text: r.error, code: r.code });
        if (success) setDone(success);
        onDone?.(r.data);
        if (refresh) router.refresh();
      } catch { setError({ text: "The server could not be reached. Check your connection and try again." }); }
    });
  }, [action, onDone, refresh, router, success]);
  return { run, pending, error, done, clear: () => { setError(null); setDone(null); } };
}
