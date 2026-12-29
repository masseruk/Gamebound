import type { Metadata } from "next";
import Link from "next/link";
import { inArray, eq, and } from "drizzle-orm";
import { Cover } from "@/components/game";
import { CompleteDialog, SessionDialog, TimerButton, TrackButtons } from "@/components/game-actions";
import { Empty, LinkButton, Meter, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { gameOwnership, monthlyAttempts } from "@/db/schema";
import { now } from "@/lib/clock";
import { formatMinutes } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { formatDate, toLocalInput } from "@/lib/time";
import { cardsFor } from "@/modules/library/service";
import { achievementCounts, playtimeFor } from "@/modules/tracking/playtime";
import { nowPlaying, runningTimer } from "@/modules/tracking/service";

export const metadata: Metadata = { title: "Now Playing" };
export default async function Playing() {
  const user = await requireUser(), rows = await nowPlaying(user.id), ids = rows.map((r) => r.gameId);
  const [cards, counts, timer, active, time, auto] = await Promise.all([cardsFor(user.id, ids), achievementCounts(ids), runningTimer(user.id), db.select({ gameId: monthlyAttempts.gameId }).from(monthlyAttempts).where(and(eq(monthlyAttempts.userId, user.id), eq(monthlyAttempts.status, "active"))), playtimeFor(user.id, ids), ids.length ? db.select({ g: gameOwnership.gameId, m: gameOwnership.playtimeMinutes }).from(gameOwnership).where(inArray(gameOwnership.gameId, ids)) : []]);
  const at = toLocalInput(now(), user.tz);
  return <><PageHeader title="Now Playing" intro={rows.length ? undefined : "Track as many games as you like, alongside your Game of the Month."}><LinkButton href="/library">Find a game to start</LinkButton></PageHeader>
    {rows.length ? <ul className="divide-y border-y">{rows.map((r) => { const g = cards.find((c) => c.id === r.gameId); if (!g) return null; const a = counts.get(g.id), monthly = active[0]?.gameId === g.id, automatic = auto.some((o) => o.g === g.id && o.m !== null), minutes = time.get(g.id)?.minutes ?? 0; return <li key={r.id} className="grid grid-cols-[6rem_1fr] gap-x-6 gap-y-4 py-7 sm:grid-cols-[8rem_1fr]"><Link href={`/games/${g.id}`} tabIndex={-1} aria-hidden><Cover game={g} sizes="8rem" className={r.status === "paused" ? "opacity-60" : ""} /></Link>
      <div className="min-w-0"><p className="hint">{[monthly && "Your Game of the Month", r.status === "paused" && "Paused", r.number > 1 && `Playthrough ${r.number}`].filter(Boolean).join(", ") || "Playing"}</p><h2 className="font-book text-2xl font-semibold"><Link href={`/games/${g.id}`} className="hover:text-accent">{g.title}</Link></h2><p className="mt-1 text-muted">{formatMinutes(minutes)} played. Started {formatDate(new Date(r.startedAt), user.tz, "d LLLL yyyy")}, last active {formatDate(new Date(r.lastActive), user.tz, "d LLLL")}.</p>
        {a && <div className="mt-3 max-w-xs"><Meter value={a.unlocked / a.total} label={`${g.title} achievements`} /><p className="hint mt-1">{a.unlocked} of {a.total} achievements</p></div>}
        {g.ttbMain && minutes < g.ttbMain && <p className="hint mt-1">People usually take {formatMinutes(g.ttbMain)} for the story.</p>}
        <div className="mt-4 hidden flex-wrap gap-2 sm:flex"><Actions g={g} r={r} at={at} automatic={automatic} monthly={monthly} minutes={minutes} timer={!!timer} /></div></div>
      <div className="col-span-2 flex flex-wrap gap-2 sm:hidden"><Actions g={g} r={r} at={at} automatic={automatic} monthly={monthly} minutes={minutes} timer={!!timer} /></div></li>; })}</ul> : <Empty title="You are not playing anything" action={<LinkButton href="/library?played=unplayed">Browse games you have not played</LinkButton>}>Open a game and choose Start playing.</Empty>}</>;
}
const Actions = ({ g, r, at, automatic, monthly, minutes, timer }: { g: { id: string; title: string; platforms: string[] }; r: { status: "playing" | "paused" }; at: string; automatic: boolean; monthly: boolean; minutes: number; timer: boolean }) => <><LinkButton href={`/journal/new?game=${g.id}`} small tone="primary">Write an entry</LinkButton><SessionDialog gameId={g.id} platforms={g.platforms} automatic={automatic} now={at} small />{!timer && <TimerButton gameId={g.id} small />}<CompleteDialog gameId={g.id} title={g.title} minutes={minutes} now={at} monthly={monthly} small /><TrackButtons gameId={g.id} live={r.status} played small /></>;
