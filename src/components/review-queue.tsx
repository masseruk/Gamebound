"use client";
import { useState } from "react";
import { setHistory } from "@/app/actions/library";
import { Cover } from "./game";
import { Button, Note } from "./ui";
import { useAction } from "./use-action";

type Item = { id: string; title: string; coverUrl: string | null; accent: string | null; platforms: string[] };
/** Three answers for each game, or one answer for a whole selection. */
export function ReviewQueue({ items, total }: { items: Item[]; total: number }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const a = useAction(setHistory, { onDone: () => setPicked(new Set()) });
  const all = picked.size === items.length && items.length > 0;
  const answer = (ids: string[], history: "played" | "unplayed") => a.run({ ids, history });
  return <div>
    <div className="sticky top-0 z-10 -mx-2 mb-2 flex flex-wrap items-center gap-2 bg-ground px-2 py-3">
      <label className="mr-auto flex min-h-11 items-center gap-3"><input type="checkbox" className="check" checked={all} onChange={() => setPicked(all ? new Set() : new Set(items.map((i) => i.id)))} />{picked.size ? `${picked.size} selected` : `Select all ${items.length} shown`}</label>
      <Button small tone="primary" disabled={!picked.size || a.pending} onClick={() => answer([...picked], "unplayed")}>Never played</Button>
      <Button small disabled={!picked.size || a.pending} onClick={() => answer([...picked], "played")}>Played before</Button>
    </div>
    {a.error && <Note tone="error" className="mb-3">{a.error.text}</Note>}
    <ul className="divide-y border-y">{items.map((g) => <li key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
      <label className="flex min-w-0 flex-1 basis-64 items-center gap-3"><input type="checkbox" className="check" checked={picked.has(g.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (!n.delete(g.id)) n.add(g.id); return n; })} />
        <Cover game={g} sizes="40px" className="w-10 shrink-0" /><span className="min-w-0"><span className="block truncate font-semibold">{g.title}</span><span className="hint block truncate">{g.platforms.join(", ")}</span></span></label>
      <span className="flex gap-1.5"><Button small disabled={a.pending} onClick={() => answer([g.id], "unplayed")} aria-label={`${g.title}: never played`}>Never played</Button><Button small tone="quiet" disabled={a.pending} onClick={() => answer([g.id], "played")} aria-label={`${g.title}: played before`}>Played</Button></span></li>)}</ul>
    {total > items.length && <p className="hint mt-4">{(total - items.length).toLocaleString("en-GB")} more after these.</p>}
  </div>;
}
