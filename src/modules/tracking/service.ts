import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type Q, type Tx } from "@/db";
import { completions, games, gamingSessions, journalEntries, playthroughs, playtimeAdjustments, type COMPLETION_TYPES, type Game, type GameStatus } from "@/db/schema";
import { now } from "@/lib/clock";
import { UserError } from "@/lib/errors";
import { completeActiveChallenge } from "@/modules/challenge/service";
import { achievementCounts, captureBaseline, gamePlaytime, hasAutomaticPlaytime } from "./playtime";

export async function ownGame(userId: string, gameId: string, q: Q = db): Promise<Game> {
  const [game] = await q.select().from(games).where(and(eq(games.id, gameId), eq(games.userId, userId), isNull(games.deletedAt)));
  if (!game) throw new UserError("That game is not in your library.", "not_found");
  return game;
}
export const livePlaythrough = async (gameId: string, q: Q = db) =>
  (await q.select().from(playthroughs).where(and(eq(playthroughs.gameId, gameId), inArray(playthroughs.status, ["playing", "paused"]))))[0] ?? null;
export const latestPlaythrough = async (gameId: string, q: Q = db) =>
  (await q.select().from(playthroughs).where(eq(playthroughs.gameId, gameId)).orderBy(desc(playthroughs.number)).limit(1))[0] ?? null;

/** Starts tracking, or carries on with the playthrough already in progress. */
export async function startPlaying(tx: Tx, userId: string, gameId: string, options: { platform?: string | null; startedAt?: Date } = {}) {
  await tx.execute(sql`select 1 from ${games} where id = ${gameId} for update`);
  const game = await ownGame(userId, gameId, tx);
  const live = await livePlaythrough(gameId, tx);
  if (live) {
    if (live.status === "paused") await tx.update(playthroughs).set({ status: "playing" }).where(eq(playthroughs.id, live.id));
    await tx.update(games).set({ status: live.number > 1 ? "replaying" : "playing" }).where(eq(games.id, gameId));
    return { ...live, status: "playing" as const };
  }
  const previous = await latestPlaythrough(gameId, tx);
  const again = !!previous || ["completed", "fully_completed"].includes(game.status);
  const [created] = await tx.insert(playthroughs).values({
    userId, gameId, number: (previous?.number ?? 0) + 1, platform: options.platform ?? null, startedAt: options.startedAt ?? now(), baseline: await captureBaseline(gameId, now(), tx),
  }).returning();
  await tx.update(games).set({ status: again ? "replaying" : "playing" }).where(eq(games.id, gameId));
  return created;
}

export async function setPlaythroughStatus(userId: string, gameId: string, status: "playing" | "paused" | "abandoned") {
  return db.transaction(async (tx) => {
    if (status === "playing") return startPlaying(tx, userId, gameId);
    await ownGame(userId, gameId, tx);
    const live = await livePlaythrough(gameId, tx);
    if (!live) throw new UserError("You are not tracking this game at the moment.");
    await tx.update(playthroughs).set({ status, endedAt: status === "abandoned" ? now() : null }).where(eq(playthroughs.id, live.id));
    await tx.update(games).set({ status, ...(status === "abandoned" ? { playHistory: "played" as const } : {}) }).where(eq(games.id, gameId));
    return live;
  });
}

/** A direct correction of the record, for games played elsewhere or long ago. Never touches a monthly result. */
export async function setGameStatus(userId: string, ids: string[], status: GameStatus) {
  const played = status !== "unplayed" && status !== "unknown";
  return db.transaction(async (tx) => {
    const rows = await tx.update(games).set({
      status, playHistory: status === "unknown" ? "unknown" : played ? "played" : "unplayed", playHistorySource: "manual",
    }).where(and(eq(games.userId, userId), inArray(games.id, ids), isNull(games.deletedAt))).returning({ id: games.id });
    const own = rows.map((r) => r.id);
    if (!own.length) return 0;
    const live = and(inArray(playthroughs.gameId, own), inArray(playthroughs.status, ["playing", "paused"]));
    if (["completed", "fully_completed"].includes(status)) await tx.update(playthroughs).set({ status: "completed", endedAt: now() }).where(live);
    else if (status === "abandoned" || !played) await tx.update(playthroughs).set({ status: "abandoned", endedAt: now() }).where(live);
    else if (status === "paused") await tx.update(playthroughs).set({ status: "paused" }).where(live);
    else for (const id of own) await startPlaying(tx, userId, id);
    return own.length;
  });
}

export async function setPlayHistory(userId: string, ids: string[], history: "played" | "unplayed" | "unknown") {
  const rows = await db.update(games).set({
    playHistory: history, playHistorySource: history === "unknown" ? "auto" : "manual",
    status: history === "unplayed" ? sql`case when ${games.status} = 'unknown' then 'unplayed' else ${games.status} end`
      : history === "played" ? sql`case when ${games.status} = 'unplayed' then 'unknown' else ${games.status} end` : sql`${games.status}`,
  }).where(and(eq(games.userId, userId), inArray(games.id, ids), isNull(games.deletedAt))).returning({ id: games.id });
  return rows.length;
}

export type SessionInput = { gameId: string; startedAt: Date; endedAt: Date; platform: string | null; notes: string | null; platformCounted?: boolean };

export async function recordSession(userId: string, input: SessionInput & { id?: string }) {
  const minutes = Math.round((input.endedAt.getTime() - input.startedAt.getTime()) / 60_000);
  if (minutes <= 0) throw new UserError("The session has to end after it starts.");
  if (minutes > 48 * 60) throw new UserError("A single session cannot be longer than 48 hours. Split it into days.");
  if (input.endedAt.getTime() > now().getTime() + 5 * 60_000) throw new UserError("The session ends in the future.");
  await ownGame(userId, input.gameId);
  const platformCounted = input.platformCounted ?? (await hasAutomaticPlaytime(input.gameId));
  const values = { startedAt: input.startedAt, endedAt: input.endedAt, minutes, platform: input.platform, notes: input.notes, platformCounted };
  return db.transaction(async (tx) => {
    let row;
    if (input.id) {
      [row] = await tx.update(gamingSessions).set(values).where(and(eq(gamingSessions.id, input.id), eq(gamingSessions.userId, userId))).returning();
      if (!row) throw new UserError("That session no longer exists.");
    } else {
      const [pt] = await tx.select().from(playthroughs).where(and(eq(playthroughs.gameId, input.gameId), sql`${playthroughs.startedAt} <= ${input.endedAt.toISOString()}::timestamptz`)).orderBy(desc(playthroughs.number)).limit(1);
      [row] = await tx.insert(gamingSessions).values({ userId, gameId: input.gameId, playthroughId: pt?.id ?? null, ...values }).returning();
    }
    await tx.update(games).set({ playHistory: "played" }).where(eq(games.id, input.gameId));
    return row;
  });
}
export const deleteSession = (userId: string, id: string) => db.delete(gamingSessions).where(and(eq(gamingSessions.id, id), eq(gamingSessions.userId, userId)));

export const runningTimer = async (userId: string) => (await db.select({ id: gamingSessions.id, gameId: gamingSessions.gameId, startedAt: gamingSessions.startedAt, title: games.title })
  .from(gamingSessions).innerJoin(games, eq(games.id, gamingSessions.gameId)).where(and(eq(gamingSessions.userId, userId), isNull(gamingSessions.endedAt))))[0] ?? null;

export async function startTimer(userId: string, gameId: string) {
  const running = await runningTimer(userId);
  if (running) throw new UserError(`The timer is already running for ${running.title}. Stop it first.`);
  return db.transaction(async (tx) => {
    const pt = await startPlaying(tx, userId, gameId);
    const [row] = await tx.insert(gamingSessions).values({
      userId, gameId, playthroughId: pt.id, startedAt: now(), source: "timer", platform: pt.platform, platformCounted: await hasAutomaticPlaytime(gameId, tx),
    }).onConflictDoNothing().returning();
    if (!row) throw new UserError("The timer is already running.");
    return row;
  });
}
export async function stopTimer(userId: string, options: { discard?: boolean; notes?: string | null } = {}) {
  const running = await runningTimer(userId);
  if (!running) throw new UserError("The timer is not running.");
  const minutes = Math.round((now().getTime() - running.startedAt.getTime()) / 60_000);
  if (options.discard || minutes < 1) {
    await deleteSession(userId, running.id);
    return { minutes: 0, gameId: running.gameId };
  }
  await db.transaction(async (tx) => {
    await tx.update(gamingSessions).set({ endedAt: now(), minutes, notes: options.notes ?? null }).where(and(eq(gamingSessions.id, running.id), isNull(gamingSessions.endedAt)));
    await tx.update(games).set({ playHistory: "played" }).where(eq(games.id, running.gameId));
  });
  return { minutes, gameId: running.gameId };
}

export async function adjustPlaytime(userId: string, gameId: string, targetMinutes: number, reason: string | null) {
  await ownGame(userId, gameId);
  const current = (await gamePlaytime(userId, gameId)).minutes;
  if (current === targetMinutes) return;
  await db.insert(playtimeAdjustments).values({ userId, gameId, minutes: targetMinutes - current, reason });
  if (targetMinutes > 0) await db.update(games).set({ playHistory: "played" }).where(eq(games.id, gameId));
}

export type CompletionInput = { gameId: string; type: (typeof COMPLETION_TYPES)[number]; completedAt: Date; playtimeMinutes: number | null; note: string | null };

/**
 * Records a completion. If the game is the active Game of the Month this also completes the challenge and pays
 * the reward, in the same transaction, so there is never a completion without its reward or the reverse.
 */
export async function completeGame(userId: string, input: CompletionInput) {
  if (input.completedAt.getTime() > now().getTime() + 5 * 60_000) throw new UserError("The completion date is in the future.");
  return db.transaction(async (tx) => {
    // The month's row is locked before the game's, in the same order as every other challenge operation.
    const challenge = await completeActiveChallenge(tx, userId, input.gameId);
    await tx.execute(sql`select 1 from ${games} where id = ${input.gameId} for update`);
    await ownGame(userId, input.gameId, tx);
    let pt = await livePlaythrough(input.gameId, tx);
    if (!pt) {
      const last = await latestPlaythrough(input.gameId, tx);
      [pt] = await tx.insert(playthroughs).values({
        userId, gameId: input.gameId, number: (last?.number ?? 0) + 1, startedAt: input.completedAt, baseline: await captureBaseline(input.gameId, now(), tx),
      }).returning();
    }
    const endedAt = input.completedAt < pt.startedAt ? pt.startedAt : input.completedAt;
    await tx.update(playthroughs).set({ status: "completed", endedAt }).where(eq(playthroughs.id, pt.id));
    const counts = (await achievementCounts([input.gameId], tx)).get(input.gameId);
    const minutes = input.playtimeMinutes ?? ((await gamePlaytime(userId, input.gameId, null, tx)).minutes || null);
    const [completion] = await tx.insert(completions).values({
      userId, gameId: input.gameId, playthroughId: pt.id, attemptId: challenge?.attemptId ?? null, type: input.type, completedAt: input.completedAt,
      playtimeMinutes: minutes, achievementsUnlocked: counts?.unlocked ?? null, achievementsTotal: counts?.total ?? null, note: input.note,
    }).returning();
    await tx.update(games).set({ status: input.type === "full" ? "fully_completed" : "completed", playHistory: "played" }).where(eq(games.id, input.gameId));
    return { completion, playthroughId: pt.id, challenge };
  });
}

/** Removes a mistaken completion. The monthly result and its coins stand, so this cannot be used to earn twice. */
export async function deleteCompletion(userId: string, id: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(completions).where(and(eq(completions.id, id), eq(completions.userId, userId))).returning();
    if (!row) return;
    if (!(await tx.$count(completions, eq(completions.gameId, row.gameId)))) await tx.update(games).set({ status: "paused" }).where(eq(games.id, row.gameId));
    if (row.playthroughId && !(await livePlaythrough(row.gameId, tx))) {
      await tx.update(playthroughs).set({ status: "paused", endedAt: null }).where(eq(playthroughs.id, row.playthroughId));
    }
  });
}

export const hasJournalOrSessions = async (tx: Q, playthroughId: string) =>
  (await tx.$count(gamingSessions, eq(gamingSessions.playthroughId, playthroughId))) + (await tx.$count(journalEntries, eq(journalEntries.playthroughId, playthroughId))) > 0;

/** Every playthrough in progress, most recently active first. */
export const nowPlaying = async (userId: string) => (await db.execute(sql`
  select p.id, p.game_id as "gameId", p.status, p.number, p.started_at as "startedAt", greatest(p.started_at,
      (select max(s.started_at) from ${gamingSessions} s where s.game_id = p.game_id), (select max(j.entry_at) from ${journalEntries} j where j.game_id = p.game_id and j.deleted_at is null),
      (select max(o.last_played_at) from game_ownership o where o.game_id = p.game_id)) as "lastActive"
  from ${playthroughs} p join ${games} g on g.id = p.game_id where p.user_id = ${userId} and p.status in ('playing','paused') and g.deleted_at is null
  order by p.status = 'paused', "lastActive" desc`)).rows as { id: string; gameId: string; status: "playing" | "paused"; number: number; startedAt: string | Date; lastActive: string | Date }[];
