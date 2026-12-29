import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  achievements, coinTransactions, completions, gameOwnership, games, gamingSessions, journalEntries, monthlyAttempts, monthlyChallenges, playtimeSnapshots, reviews, screenshots,
} from "@/db/schema";
import { playtimeQuery } from "@/modules/tracking/playtime";

export type Range = { start: Date; end: Date } | null;
export type Row = { label: string; value: number };
export type GameRow = { id: string; title: string; value: number };

const one = async <T>(q: SQL) => (await db.execute(q)).rows[0] as T;
const many = async <T>(q: SQL) => (await db.execute(q)).rows as T[];
const within = (column: SQL, r: Range) => (r ? sql`and ${column} >= ${r.start.toISOString()}::timestamptz and ${column} < ${r.end.toISOString()}::timestamptz` : sql``);
const mine = (userId: string) => sql`g.user_id = ${userId} and g.deleted_at is null and g.kind = 'game' and exists (select 1 from ${gameOwnership} o where o.game_id = g.id and o.status = 'owned')`;

/* ───────── Library ───────── */

export async function libraryStats(userId: string) {
  const [totals, stores, platforms, genres, decades] = await Promise.all([
    one<{ games: number; copies: number; played: number; unplayed: number; unknown: number; completed: number; backlog: number; backlog_minutes: number; backlog_timed: number }>(sql`
      select count(*)::int as games, (select count(*)::int from ${gameOwnership} o join ${games} g on g.id = o.game_id where o.user_id = ${userId} and o.status = 'owned' and g.deleted_at is null and g.kind = 'game') as copies,
        count(*) filter (where g.play_history = 'played')::int as played, count(*) filter (where g.play_history = 'unplayed')::int as unplayed, count(*) filter (where g.play_history = 'unknown')::int as unknown,
        count(*) filter (where g.status in ('completed','fully_completed'))::int as completed, count(*) filter (where g.status in ('unplayed','playing','paused'))::int as backlog,
        coalesce(sum(g.ttb_main) filter (where g.status = 'unplayed'), 0)::int as backlog_minutes, count(*) filter (where g.status = 'unplayed' and g.ttb_main is not null)::int as backlog_timed
      from ${games} g where ${mine(userId)}`),
    many<Row>(sql`select o.storefront as label, count(distinct o.game_id)::int as value from ${gameOwnership} o join ${games} g on g.id = o.game_id where ${mine(userId)} and o.status = 'owned' group by 1 order by 2 desc`),
    many<Row>(sql`select o.platform as label, count(distinct o.game_id)::int as value from ${gameOwnership} o join ${games} g on g.id = o.game_id where ${mine(userId)} and o.status = 'owned' group by 1 order by 2 desc, 1`),
    many<Row>(sql`select v as label, count(*)::int as value from ${games} g, unnest(g.genres) v where ${mine(userId)} group by 1 order by 2 desc, 1`),
    many<Row>(sql`select (g.release_year / 10 * 10)::text as label, count(*)::int as value from ${games} g where ${mine(userId)} and g.release_year is not null group by 1 order by 1`),
  ]);
  return { ...totals, stores, platforms, genres, decades };
}

/* ───────── Monthly challenge ───────── */

export type MonthRow = {
  month: string; state: string; ended: boolean; theme: string | null; rerolled: boolean;
  attempts: { id: string; gameId: string; title: string; status: string; accent: string | null; coverUrl: string | null; minutes: number | null; rating: number | null; selectedAt: string; endedAt: string | null; reason: string | null }[];
};
export async function monthHistory(userId: string): Promise<MonthRow[]> {
  return many<MonthRow>(sql`
    select to_char(c.month, 'YYYY-MM-DD') as month, c.state, c.ended_at is not null as ended, c.theme->>'name' as theme, c.reroll_used_at is not null as rerolled,
      coalesce((select json_agg(json_build_object('id', a.id, 'gameId', g.id, 'title', g.title, 'status', a.status, 'accent', g.accent, 'coverUrl', g.cover_url, 'minutes', a.challenge_minutes, 'selectedAt', a.selected_at, 'endedAt', a.ended_at, 'reason', a.abandon_reason,
        'rating', (select r.overall::float from ${reviews} r where r.game_id = g.id and r.overall is not null order by r.reviewed_at desc limit 1)) order by a.sequence)
        from ${monthlyAttempts} a join ${games} g on g.id = a.game_id where a.challenge_id = c.id), '[]'::json) as attempts
    from ${monthlyChallenges} c where c.user_id = ${userId} order by c.month`);
}

/** Longest and current runs of consecutive months for which `hit` is true. The month in progress never breaks a run. */
export function streaks(months: MonthRow[], hit: (m: MonthRow) => boolean) {
  let run = 0, best = 0;
  for (const m of months) {
    if (hit(m)) best = Math.max(best, ++run);
    else if (m.ended) run = 0;
  }
  return { current: run, best };
}

export function summariseMonths(months: MonthRow[]) {
  const picks = months.flatMap((m) => m.attempts.filter((a) => a.status !== "rerolled"));
  const taken = months.filter((m) => m.attempts.some((a) => a.status !== "rerolled"));
  const done = picks.filter((a) => a.status === "completed");
  // A month still in progress has no result yet, so it is left out of the rates.
  const settled = taken.filter((m) => m.ended || m.state === "COMPLETED" || m.state === "CLOSED");
  const settledPicks = picks.filter((a) => a.status !== "active");
  const rated = picks.filter((a) => a.rating !== null);
  const days = done.map((a) => (new Date(a.endedAt!).getTime() - new Date(a.selectedAt).getTime()) / 86_400_000);
  const mean = (n: number[]) => (n.length ? n.reduce((x, y) => x + y, 0) / n.length : null);
  return {
    selections: picks.length, months: taken.length, completed: done.length,
    completionRate: settled.length ? settled.filter((m) => m.state === "COMPLETED").length / settled.length : null,
    abandonmentRate: settledPicks.length ? settledPicks.filter((a) => a.status === "abandoned").length / settledPicks.length : null,
    unfinished: months.filter((m) => m.state === "UNFINISHED").length, minutes: picks.reduce((n, a) => n + (a.minutes ?? 0), 0), averageRating: mean(rated.map((a) => a.rating!)), averageDays: mean(days),
    rerolls: months.filter((m) => m.rerolled).length, participation: streaks(months, (m) => m.attempts.some((a) => a.status !== "rerolled")), completion: streaks(months, (m) => m.state === "COMPLETED"),
  };
}

export async function challengeStats(userId: string, range: Range) {
  const all = await monthHistory(userId);
  const months = range ? all.filter((m) => { const t = Date.parse(m.month) + 12 * 3_600_000; return t >= range.start.getTime() && t < range.end.getTime(); }) : all;
  const picked = sql`select distinct a.game_id from ${monthlyAttempts} a where a.user_id = ${userId} and a.status <> 'rerolled' ${within(sql`a.selected_at`, range)}`;
  const [coins, genres, platforms] = await Promise.all([
    one<{ earned: number; spent: number }>(sql`select coalesce(sum(t.amount) filter (where t.type = 'completion_reward'), 0)::int as earned, coalesce(-sum(t.amount) filter (where t.type = 'abandonment'), 0)::int as spent from ${coinTransactions} t where t.user_id = ${userId} ${within(sql`t.created_at`, range)}`),
    many<Row>(sql`select v as label, count(*)::int as value from ${games} g, unnest(g.genres) v where g.id in (${picked}) group by 1 order by 2 desc, 1 limit 8`),
    many<Row>(sql`select o.platform as label, count(distinct o.game_id)::int as value from ${gameOwnership} o where o.game_id in (${picked}) group by 1 order by 2 desc, 1 limit 8`),
  ]);
  return { ...summariseMonths(months), coins, genres, platforms };
}

/* ───────── Personal ───────── */

export async function personalStats(userId: string, range: Range, tz: string) {
  const time = playtimeQuery(userId, range);
  const latest = sql`select distinct on (r.game_id) r.game_id, r.overall::float as overall from ${reviews} r where r.user_id = ${userId} and r.overall is not null ${within(sql`r.reviewed_at`, range)} order by r.game_id, r.reviewed_at desc`;
  const month = (c: SQL) => sql`to_char(${c} at time zone ${tz}, 'YYYY-MM-01')`;
  const [totals, mostPlayed, genres, platforms, ratings, highest, lengths, completionsBy, timeBy, journaled] = await Promise.all([
    one<{ completed: number; minutes: number; games: number; achievements: number; entries: number; words: number; shots: number; sessions: number; average: number | null }>(sql`select
      (select count(*)::int from ${completions} c where c.user_id = ${userId} ${within(sql`c.completed_at`, range)}) as completed,
      (select coalesce(sum(t.minutes), 0)::int from (${time}) t) as minutes, (select count(*) filter (where t.minutes > 0)::int from (${time}) t) as games,
      (select count(*)::int from ${achievements} a where a.user_id = ${userId} and a.unlocked ${range ? within(sql`a.unlocked_at`, range) : sql``}) as achievements,
      (select count(*)::int from ${journalEntries} j where j.user_id = ${userId} and j.deleted_at is null ${within(sql`j.created_at`, range)}) as entries,
      (select coalesce(sum(j.word_count), 0)::int from ${journalEntries} j where j.user_id = ${userId} and j.deleted_at is null ${within(sql`j.created_at`, range)}) as words,
      (select count(*)::int from ${screenshots} s where s.user_id = ${userId} and s.status <> 'dismissed' ${within(sql`s.captured_at`, range)}) as shots,
      (select count(*)::int from ${gamingSessions} s where s.user_id = ${userId} and s.ended_at is not null ${within(sql`s.started_at`, range)}) as sessions,
      (select avg(l.overall)::float from (${latest}) l) as average`),
    many<GameRow>(sql`select g.id, g.title, t.minutes as value from (${time}) t join ${games} g on g.id = t.game_id where t.minutes > 0 and g.deleted_at is null order by 3 desc, 2 limit 10`),
    many<Row>(sql`select v as label, sum(t.minutes)::int as value from (${time}) t join ${games} g on g.id = t.game_id, unnest(g.genres) v where t.minutes > 0 group by 1 order by 2 desc, 1 limit 10`),
    many<Row>(sql`select p.platform as label, sum(t.minutes)::int as value from (${time}) t join lateral (select o.platform from ${gameOwnership} o where o.game_id = t.game_id order by o.playtime_minutes desc nulls last limit 1) p on true where t.minutes > 0 group by 1 order by 2 desc, 1 limit 10`),
    many<Row>(sql`select l.overall::text as label, count(*)::int as value from (${latest}) l group by l.overall order by l.overall`),
    many<GameRow>(sql`select g.id, g.title, l.overall as value from (${latest}) l join ${games} g on g.id = l.game_id where g.deleted_at is null order by 3 desc, 2 limit 10`),
    many<GameRow>(sql`select g.id, g.title, c.playtime_minutes as value from ${completions} c join ${games} g on g.id = c.game_id where c.user_id = ${userId} and c.playtime_minutes > 0 and g.deleted_at is null ${within(sql`c.completed_at`, range)} order by 3 desc, 2`),
    many<Row>(sql`select ${month(sql`c.completed_at`)} as label, count(*)::int as value from ${completions} c where c.user_id = ${userId} ${within(sql`c.completed_at`, range)} group by 1 order by 1`),
    many<Row>(sql`select label, sum(value)::int as value from (
        select ${month(sql`s.captured_at`)} as label, sum(coalesce(s.delta, 0)) as value from ${playtimeSnapshots} s where s.user_id = ${userId} ${within(sql`s.captured_at`, range)} group by 1
        union all select ${month(sql`x.started_at`)}, sum(x.minutes) from ${gamingSessions} x where x.user_id = ${userId} and not x.platform_counted and x.ended_at is not null ${within(sql`x.started_at`, range)} group by 1) u
      group by 1 having sum(value) > 0 order by 1`),
    many<GameRow>(sql`select g.id, g.title, count(*)::int as value from ${journalEntries} j join ${games} g on g.id = j.game_id where j.user_id = ${userId} and j.deleted_at is null ${within(sql`j.created_at`, range)} group by g.id order by 3 desc, 2 limit 10`),
  ]);
  return { ...totals, mostPlayed, genres, platforms, ratings, highest, longest: lengths[0] ?? null, shortest: lengths.at(-1) ?? null, completionsByMonth: completionsBy, timeByMonth: timeBy, journaled };
}

/** When dated playtime begins. Anything earlier exists only as undated totals. */
export async function coverageStart(userId: string) {
  const { at } = await one<{ at: string | null }>(sql`select least((select min(captured_at) from ${playtimeSnapshots} where user_id = ${userId}), (select min(started_at) from ${gamingSessions} where user_id = ${userId})) as at`);
  return at ? new Date(at) : null;
}
export const activeYears = async (userId: string, tz: string) => (await many<{ y: number }>(sql`
  select distinct extract(year from t at time zone ${tz})::int as y from (
    select completed_at as t from ${completions} where user_id = ${userId} union all select entry_at from ${journalEntries} where user_id = ${userId} and deleted_at is null union all select started_at from ${gamingSessions} where user_id = ${userId}
    union all select captured_at from ${playtimeSnapshots} where user_id = ${userId} and delta > 0 union all select selected_at from ${monthlyAttempts} where user_id = ${userId}) u order by 1 desc`)).map((r) => r.y);
