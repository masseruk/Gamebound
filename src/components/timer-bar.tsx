"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { endTimer } from "@/app/actions/play";
import { Button } from "./ui";
import { DialogButton } from "./dialog";
import { useAction } from "./use-action";

export function TimerBar({ gameId, title, startedAt }: { gameId: string; title: string; startedAt: string }) {
  const [now, setNow] = useState<number | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- starts after hydration, because the server's clock may differ
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const stop = useAction(endTimer), s = now === null ? 0 : Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000)), two = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b bg-accent-deep px-4 py-2 sm:px-8">
      <p className="min-w-0 truncate">Playing <Link href={`/games/${gameId}`} className="font-semibold underline underline-offset-4">{title}</Link> <span className="ml-2 tabular-nums" role="timer">{now === null ? "" : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`}</span></p>
      <span className="flex items-center gap-2">{stop.error && <span role="alert" className="text-sm">{stop.error.text}</span>}
        <Button small tone="primary" disabled={stop.pending} onClick={() => stop.run({ notes: null })}>Stop and save</Button>
        <DialogButton small tone="quiet" label="Discard" title="Discard this session?">{(close) => <><p className="text-muted">The time since you pressed start will not be recorded.</p><div className="mt-6 flex justify-end gap-2"><Button tone="quiet" onClick={close}>Keep timing</Button><Button tone="danger" onClick={() => { stop.run({ discard: true, notes: null }); close(); }}>Discard</Button></div></>}</DialogButton></span>
    </div>
  );
}
