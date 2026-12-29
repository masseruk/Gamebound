import { and, eq, gte, isNull, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { completions, games, gamingSessions, playtimeSnapshots, journalEntries, screenshots } from "@/db/schema";
import type { MonthOutcome } from "@/lib/labels";
import { dayKey, monthBounds, type MonthKey } from "@/lib/time";
import type { MonthRow } from "@/modules/stats/service";

/** How a month is shown. Derived from the stored state, which never changes once the month has ended. */
export function outcomeOf(row: MonthRow | undefined, month: MonthKey, current: MonthKey): MonthOutcome {
  if (month > current) return "future";
  if (!row) return "skipped";
  if (row.state === "COMPLETED") return "completed";
  if (row.state === "UNFINISHED") return "unfinished";
  if (month === current && row.state !== "CLOSED") return "current";
  return row.attempts.some((a) => a.status === "abandoned" || a.status === "stopped") ? "abandoned" : "skipped";
}
/** The attempt that stands for the month: the completed one, or else the last one that was not rerolled. */
export const headline = (row: MonthRow | undefined) => row?.attempts.find((a) => a.status === "completed") ?? row?.attempts.findLast((a) => a.status !== "rerolled") ?? null;

export type DayEvent = { day: string; kind: "session" | "entry" | "completion"; title: string; gameId: string | null; href: string; detail: string | null; about?: boolean };

export async function monthEvents(userId: string, month: MonthKey, tz: string): Promise<DayEvent[]> {
  const { start, end } = monthBounds(month, tz);
  const [s, j, c] = await Promise.all([
    // One line for each game and day. Time a platform reported and time written down by hand can describe the same evening, so the larger counts.
    db.execute(sql`select day, game_id as "gameId", g.title, (greatest(sum(imported), sum(counted)) + sum(extra))::int as minutes, sum(imported) > sum(counted) as about from (
        select to_char(s.captured_at at time zone ${tz}, 'YYYY-MM-DD') as day, s.game_id, coalesce(s.delta, 0) as imported, 0 as counted, 0 as extra from ${playtimeSnapshots} s where s.user_id = ${userId} and s.delta > 0 and s.captured_at >= ${start.toISOString()}::timestamptz and s.captured_at < ${end.toISOString()}::timestamptz
        union all select to_char(x.started_at at time zone ${tz}, 'YYYY-MM-DD'), x.game_id, 0, case when x.platform_counted then x.minutes else 0 end, case when x.platform_counted then 0 else x.minutes end from ${gamingSessions} x where x.user_id = ${userId} and x.ended_at is not null and x.started_at >= ${start.toISOString()}::timestamptz and x.started_at < ${end.toISOString()}::timestamptz) u
      join ${games} g on g.id = u.game_id where g.deleted_at is null group by day, game_id, g.title order by day, g.title`).then((r) => r.rows as { day: string; gameId: string; title: string; minutes: number; about: boolean }[]),
    db.select({ at: journalEntries.entryAt, id: journalEntries.id, entry: journalEntries.title, title: games.title, gameId: games.id }).from(journalEntries).leftJoin(games, eq(games.id, journalEntries.gameId)).where(and(eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt), gte(journalEntries.entryAt, start), lt(journalEntries.entryAt, end))),
    db.select({ at: completions.completedAt, title: games.title, gameId: games.id }).from(completions).innerJoin(games, eq(games.id, completions.gameId)).where(and(eq(completions.userId, userId), gte(completions.completedAt, start), lt(completions.completedAt, end))),
  ]);
  return [
    ...c.map((x): DayEvent => ({ day: dayKey(x.at, tz), kind: "completion", title: x.title, gameId: x.gameId, href: `/games/${x.gameId}`, detail: null })),
    ...j.map((x): DayEvent => ({ day: dayKey(x.at, tz), kind: "entry", title: x.entry ?? x.title ?? "Untitled entry", gameId: x.gameId, href: `/journal/${x.id}`, detail: x.title })),
    ...s.map((x): DayEvent => ({ day: x.day, kind: "session", title: x.title, gameId: x.gameId, href: `/games/${x.gameId}`, detail: String(x.minutes), about: x.about })),
  ];
}

export async function monthCounts(userId: string, tz: string) {
  const key = (c: unknown) => sql<string>`to_char(${c} at time zone ${tz}, 'YYYY-MM-01')`;
  const [e, s] = await Promise.all([
    db.select({ m: key(journalEntries.entryAt), n: sql<number>`count(*)::int` }).from(journalEntries).where(and(eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt))).groupBy(sql`1`),
    db.select({ m: key(screenshots.capturedAt), n: sql<number>`count(*)::int` }).from(screenshots).where(and(eq(screenshots.userId, userId), ne(screenshots.status, "dismissed"))).groupBy(sql`1`),
  ]);
  return { entries: new Map(e.map((r) => [r.m, r.n])), screenshots: new Map(s.map((r) => [r.m, r.n])) };
}
