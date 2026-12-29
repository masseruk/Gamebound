"use client";
import { Lock, Trophy } from "lucide-react";
import { useState } from "react";
import { remoteIcon } from "@/lib/icon";
import { Button, cx } from "./ui";

type Item = { id: string; name: string; description: string | null; icon: string | null; hidden: boolean; unlocked: boolean; percent: number | null; recent: boolean; during: boolean; date: string | null };
const TESTS = { all: () => true, unlocked: (a: Item) => a.unlocked, locked: (a: Item) => !a.unlocked, recent: (a: Item) => a.recent, during: (a: Item) => a.during };
export function AchievementGrid({ items, monthly }: { items: Item[]; monthly: boolean }) {
  const [view, setView] = useState<keyof typeof TESTS>("all"), [shown, setShown] = useState<Set<string>>(new Set()), list = items.filter(TESTS[view]);
  const views: [keyof typeof TESTS, string][] = [["all", "All"], ["unlocked", "Unlocked"], ["locked", "Locked"], ["recent", "Last 30 days"], ...(monthly ? [["during", "During the challenge"] as [keyof typeof TESTS, string]] : [])];
  return <><div role="group" aria-label="Show" className="mb-6 flex flex-wrap gap-2">{views.map(([k, l]) => <Button key={k} small className="min-h-11" tone={view === k ? "primary" : "plain"} aria-pressed={view === k} onClick={() => setView(k)}>{l} <span className="tabular-nums opacity-75">{items.filter(TESTS[k]).length}</span></Button>)}</div>
    {list.length ? <ul className="grid gap-x-10 gap-y-5 md:grid-cols-2 xl:grid-cols-3">{list.map((a) => { const secret = a.hidden && !a.unlocked && !shown.has(a.id); return <li key={a.id} className="flex gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {a.icon ? <img src={remoteIcon(a.icon)} alt="" width={56} height={56} loading="lazy" className={cx("size-14 shrink-0 rounded-sm bg-raised", !a.unlocked && "opacity-60")} /> : <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-sm bg-raised">{a.unlocked ? <Trophy size={22} className="text-accent" /> : <Lock size={20} className="text-muted" />}</span>}
      <div className="min-w-0"><p className="font-semibold">{a.name}</p>{secret ? <button type="button" className="link text-sm" onClick={() => setShown(new Set([...shown, a.id]))}>Secret. Show what it is</button> : <p className="hint">{a.description ?? (a.hidden ? "Steam does not reveal the description." : "")}</p>}<p className="hint">{[a.date, a.percent !== null && `${a.percent.toFixed(1)}% of players`].filter(Boolean).join(" · ")}</p></div></li>; })}</ul> : <p className="text-muted">None here.</p>}</>;
}
