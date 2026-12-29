import { and, eq, inArray, sql } from "drizzle-orm";
import { db, type Q } from "@/db";
import { achievements, gameOwnership, games, gamingSessions, playtimeAdjustments, playtimeSnapshots } from "@/db/schema";
import type { ProgressBaseline } from "@/modules/challenge/types";

export type PeriodPlaytime = { minutes: number; importedMinutes: number; sessionMinutes: number; sessions: number; estimated: boolean };

/**
 * Playtime per game, optionally within a period.
 *
 * Imported time and hand-recorded sessions overlap when a platform already counts the session, so those
 * sessions act as a floor (whichever is larger) and only the rest are added. Time imported before the first
 * snapshot has no date, so it counts towards lifetime totals and never towards a period.
 */
export function playtimeQuery(userId: string, range?: { start: Date; end: Date } | null, gameIds?: string[]) {
  const within = (column: unknown) => (range ? sql`and ${column} >= ${range.start.toISOString()}::timestamptz and ${column} < ${range.end.toISOString()}::timestamptz` : sql``);
  const only = (column: unknown) => (gameIds ? sql`and ${column} = any(array[${sql.join(gameIds.map((g) => sql`${g}`), sql`, `)}]::uuid[])` : sql``);
  const imported = range
    ? sql`select s.game_id, sum(coalesce(s.delta, 0)) as imported from ${playtimeSnapshots} s where s.user_id = ${userId} ${within(sql`s.captured_at`)} ${only(sql`s.game_id`)} group by 1`
    : sql`select o.game_id, sum(coalesce(o.playtime_minutes, 0)) as imported from ${gameOwnership} o where o.user_id = ${userId} ${only(sql`o.game_id`)} group by 1`;
  const adjust = range
    ? sql`select null::uuid as game_id, 0 as adjustment where false`
    : sql`select a.game_id, sum(a.minutes) as adjustment from ${playtimeAdjustments} a where a.user_id = ${userId} ${only(sql`a.game_id`)} group by 1`;
  return sql`
    select g.id as game_id,
      coalesce(i.imported, 0)::int as imported,
      coalesce(s.counted, 0)::int as counted,
      coalesce(s.additive, 0)::int as additive,
      coalesce(s.sessions, 0)::int as sessions,
      greatest(0, greatest(coalesce(i.imported, 0), coalesce(s.counted, 0)) + coalesce(s.additive, 0) + coalesce(j.adjustment, 0))::int as minutes
    from ${games} g
    left join (${imported}) i on i.game_id = g.id
    left join (
      select x.game_id, sum(x.minutes) filter (where x.platform_counted) as counted,
        sum(x.minutes) filter (where not x.platform_counted) as additive, count(*) as sessions
      from ${gamingSessions} x where x.user_id = ${userId} and x.ended_at is not null ${within(sql`x.started_at`)} ${only(sql`x.game_id`)} group by 1
    ) s on s.game_id = g.id
    left join (${adjust}) j on j.game_id = g.id
    where g.user_id = ${userId} ${only(sql`g.id`)}
      and (i.game_id is not null or s.game_id is not null or j.game_id is not null)`;
}

export async function playtimeFor(userId: string, gameIds: string[], range?: { start: Date; end: Date } | null, q: Q = db): Promise<Map<string, PeriodPlaytime>> {
  const out = new Map<string, PeriodPlaytime>();
  if (!gameIds.length) return out;
  const { rows } = await q.execute(playtimeQuery(userId, range, gameIds));
  for (const r of rows as { game_id: string; imported: number; counted: number; additive: number; sessions: number; minutes: number }[]) {
    out.set(r.game_id, {
      minutes: r.minutes, importedMinutes: r.imported, sessionMinutes: r.counted + r.additive, sessions: r.sessions,
      // Growth between two syncs is dated to the sync, not to when it was played.
      estimated: !!range && r.imported > r.counted,
    });
  }
  return out;
}
export const noPlaytime: PeriodPlaytime = { minutes: 0, importedMinutes: 0, sessionMinutes: 0, sessions: 0, estimated: false };
export const gamePlaytime = async (userId: string, gameId: string, range?: { start: Date; end: Date } | null, q: Q = db) =>
  (await playtimeFor(userId, [gameId], range, q)).get(gameId) ?? noPlaytime;

/** True when some platform reports playtime for this game, so progress can be measured without asking. */
export async function hasAutomaticPlaytime(gameId: string, q: Q = db) {
  return (await q.$count(gameOwnership, and(eq(gameOwnership.gameId, gameId), sql`${gameOwnership.playtimeMinutes} is not null`))) > 0;
}

export async function achievementCounts(gameIds: string[], q: Q = db): Promise<Map<string, { unlocked: number; total: number }>> {
  if (!gameIds.length) return new Map();
  const rows = await q.select({
    gameId: achievements.gameId, total: sql<number>`count(*)::int`, unlocked: sql<number>`count(*) filter (where ${achievements.unlocked})::int`,
  }).from(achievements).where(inArray(achievements.gameId, gameIds)).groupBy(achievements.gameId);
  return new Map(rows.map((r) => [r.gameId, { unlocked: r.unlocked, total: r.total }]));
}

export async function captureBaseline(gameId: string, at: Date, q: Q = db): Promise<ProgressBaseline> {
  const [own] = await q.select({ minutes: sql<number | null>`sum(${gameOwnership.playtimeMinutes})::int` }).from(gameOwnership).where(eq(gameOwnership.gameId, gameId));
  const counts = (await achievementCounts([gameId], q)).get(gameId);
  return { capturedAt: at.toISOString(), importedMinutes: own?.minutes ?? null, achievementsUnlocked: counts?.unlocked ?? null, achievementsTotal: counts?.total ?? null };
}
