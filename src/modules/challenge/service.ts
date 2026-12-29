import { randomInt } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { db, type Q, type Tx } from "@/db";
import {
  achievements, completions, gameOwnership, games, journalEntries, monthlyAttempts, monthlyCandidates, monthlyChallenges, monthlyShortlists, playthroughs, screenshots, users,
  type Attempt, type Challenge,
} from "@/db/schema";
import { now } from "@/lib/clock";
import { UserError } from "@/lib/errors";
import { ABANDON_REASONS } from "@/lib/labels";
import { addMonths, monthBounds, monthKey, monthLabel, type MonthKey } from "@/lib/time";
import { postCoins } from "@/modules/coins/service";
import { notify } from "@/modules/notifications/service";
import { getPrefs, type Prefs } from "@/modules/settings/service";
import { achievementCounts, captureBaseline, gamePlaytime, hasAutomaticPlaytime } from "@/modules/tracking/playtime";
import { hasJournalOrSessions, startPlaying } from "@/modules/tracking/service";
import { eligibleCount, eligibleIds, suggestRelaxations } from "./eligibility";
import { nextState, type ChallengeEvent } from "./machine";
import { themeForMonth } from "./themes";
import type { EligibilitySnapshot, SelectionFilters, ShortCandidate } from "./types";

/* ───────── Months and rollover ───────── */

const lockUser = (tx: Tx, userId: string) => tx.execute(sql`select 1 from ${users} where id = ${userId} for update`);

/** Closes one month exactly as it stood when it ended, even if nobody was here to see it. */
async function endMonth(tx: Tx, challenge: Challenge, tz: string) {
  const { end } = monthBounds(challenge.month, tz);
  const [active] = await tx.select().from(monthlyAttempts).where(and(eq(monthlyAttempts.challengeId, challenge.id), eq(monthlyAttempts.status, "active")));
  if (active) await finishAttempt(tx, active, "unfinished", end);
  await tx.update(monthlyShortlists).set({ status: "expired" }).where(and(eq(monthlyShortlists.challengeId, challenge.id), eq(monthlyShortlists.status, "open")));
  await tx.update(monthlyChallenges).set({ state: nextState(challenge.state, "month_end"), endedAt: end }).where(eq(monthlyChallenges.id, challenge.id));
}

/**
 * Brings the records up to date with the calendar. Called on every page view and every minute by the worker;
 * running it twice, or at the same time in two places, changes nothing further.
 */
export async function ensureMonth(userId: string, prefs?: Prefs): Promise<Challenge> {
  const { timezone } = prefs ?? (await getPrefs(userId));
  const month = monthKey(now(), timezone);
  const open = await db.select().from(monthlyChallenges).where(and(eq(monthlyChallenges.userId, userId), isNull(monthlyChallenges.endedAt)));
  if (open.length === 1 && open[0].month === month) return open[0];

  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const all = await tx.select().from(monthlyChallenges).where(eq(monthlyChallenges.userId, userId)).orderBy(asc(monthlyChallenges.month));
    const latest = all.at(-1);
    // A clock set back, or a timezone moved west, must not reopen or duplicate a month.
    if (latest && latest.month > month) return latest;
    for (const c of all) if (!c.endedAt && c.month < month) await endMonth(tx, c, timezone);
    if (latest) {
      for (let m = addMonths(latest.month, 1); m < month; m = addMonths(m, 1)) {
        await tx.insert(monthlyChallenges).values({ userId, month: m, state: "ARCHIVED", endedAt: monthBounds(m, timezone).end }).onConflictDoNothing();
      }
    }
    await tx.insert(monthlyChallenges).values({ userId, month }).onConflictDoNothing();
    const [current] = await tx.select().from(monthlyChallenges).where(and(eq(monthlyChallenges.userId, userId), eq(monthlyChallenges.month, month)));
    return current;
  });
}

/** Opens this month's row for writing. Every operation starts here, so two requests run one after the other. */
async function lockCurrent(tx: Tx, userId: string, month: MonthKey) {
  await lockUser(tx, userId);
  const [challenge] = await tx.select().from(monthlyChallenges).where(and(eq(monthlyChallenges.userId, userId), eq(monthlyChallenges.month, month))).for("update");
  if (!challenge || challenge.endedAt) throw new UserError("That month has ended. Reload the page.", "stale");
  return challenge;
}
async function move(tx: Tx, challenge: Challenge, event: ChallengeEvent, extra: Partial<typeof monthlyChallenges.$inferInsert> = {}) {
  const state = nextState(challenge.state, event);
  await tx.update(monthlyChallenges).set({ state, ...extra }).where(eq(monthlyChallenges.id, challenge.id));
}
async function withMonth<T>(userId: string, fn: (tx: Tx, challenge: Challenge, prefs: Prefs) => Promise<T>): Promise<T> {
  const prefs = await getPrefs(userId);
  const current = await ensureMonth(userId, prefs);
  return db.transaction(async (tx) => fn(tx, await lockCurrent(tx, userId, current.month), prefs));
}
const activeAttempt = async (q: Q, challengeId: string) =>
  (await q.select().from(monthlyAttempts).where(and(eq(monthlyAttempts.challengeId, challengeId), eq(monthlyAttempts.status, "active"))))[0] ?? null;

/** Freezes the attempt's figures. After this nothing about the month's result changes. */
async function finishAttempt(tx: Tx, attempt: Attempt, status: Attempt["status"], at: Date, extra: Partial<typeof monthlyAttempts.$inferInsert> = {}) {
  const counts = (await achievementCounts([attempt.gameId], tx)).get(attempt.gameId);
  // A month closed late must not absorb what happened after it ended.
  const later = { start: at, end: new Date(Math.max(now().getTime() + 60_000, at.getTime())) };
  const since = await tx.$count(achievements, and(eq(achievements.gameId, attempt.gameId), eq(achievements.unlocked, true), gte(achievements.unlockedAt, at)));
  const total = Math.max(0, (await gamePlaytime(attempt.userId, attempt.gameId, null, tx)).minutes - (await gamePlaytime(attempt.userId, attempt.gameId, later, tx)).minutes);
  const during = (await gamePlaytime(attempt.userId, attempt.gameId, { start: attempt.selectedAt, end: at }, tx)).minutes;
  await tx.update(monthlyAttempts).set({
    status, endedAt: at, finalPlaytimeMinutes: total || null, challengeMinutes: during,
    achievementsUnlocked: counts ? counts.unlocked - since : null, achievementsTotal: counts?.total ?? null, ...extra,
  }).where(eq(monthlyAttempts.id, attempt.id));
}

/* ───────── Shortlist ───────── */

/** Fisher–Yates with a cryptographic source: every game has the same chance. */
export function sample<T>(items: T[], count: number): T[] {
  const pool = [...items];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const j = i + randomInt(pool.length - i);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

const activeTheme = async (q: Q, userId: string, challenge: Challenge) =>
  challenge.themeDisabled ? null : (challenge.theme ?? (await themeForMonth(userId, challenge.month, q)));

async function drawShortlist(tx: Tx, userId: string, challenge: Challenge, prefs: Prefs, filters: SelectionFilters, kind: "initial" | "reroll" | "replacement") {
  const theme = await activeTheme(tx, userId, challenge);
  const ids = await eligibleIds({ userId, settings: prefs.settings, filters: [filters, theme?.filters] }, tx);
  if (!ids.length) throw new UserError("No games match. Relax a filter and try again.", "no_games");
  const seen = new Set((await tx.select({ id: monthlyCandidates.gameId }).from(monthlyCandidates)
    .innerJoin(monthlyShortlists, eq(monthlyShortlists.id, monthlyCandidates.shortlistId))
    .where(eq(monthlyShortlists.challengeId, challenge.id))).map((r) => r.id));
  const size = prefs.settings.selection.shortlistSize;
  const picked = sample(ids.filter((id) => !seen.has(id)), size);
  // Repeat a candidate only when there is nothing new left to show.
  if (picked.length < size) picked.push(...sample(ids.filter((id) => seen.has(id)), size - picked.length));

  await tx.update(monthlyShortlists).set({ status: "superseded" }).where(and(eq(monthlyShortlists.challengeId, challenge.id), eq(monthlyShortlists.status, "open")));
  const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${monthlyShortlists.sequence}), 0)::int` }).from(monthlyShortlists).where(eq(monthlyShortlists.challengeId, challenge.id));
  const [shortlist] = await tx.insert(monthlyShortlists).values({ challengeId: challenge.id, sequence: last + 1, kind, filters, eligibleCount: ids.length, createdAt: now() }).returning();
  const rows = await tx.select().from(games).where(inArray(games.id, picked));
  const owned = await tx.select().from(gameOwnership).where(and(inArray(gameOwnership.gameId, picked), eq(gameOwnership.status, "owned")));
  await tx.insert(monthlyCandidates).values(picked.map((gameId, position) => {
    const g = rows.find((r) => r.id === gameId)!;
    const snapshot: ShortCandidate = {
      title: g.title, releaseYear: g.releaseYear, genres: g.genres.slice(0, 4), ttbMain: g.typicalLength, description: g.description?.slice(0, 400) ?? null,
      platforms: [...new Set(owned.filter((o) => o.gameId === gameId).map((o) => o.platform))],
    };
    return { shortlistId: shortlist.id, gameId, position, snapshot };
  }));
  return { shortlist, theme };
}

export function generateShortlist(userId: string, filters: SelectionFilters) {
  return withMonth(userId, async (tx, challenge, prefs) => {
    const kind = challenge.state === "REPLACEMENT_AVAILABLE" ? "replacement" : "initial";
    nextState(challenge.state, "generate");
    const { theme } = await drawShortlist(tx, userId, challenge, prefs, filters, kind);
    await move(tx, challenge, "generate", { themeId: theme?.id ?? null, theme });
  });
}

/** Turning the theme off is allowed until a shortlist has been drawn with it. */
export function setThemeDisabled(userId: string, disabled: boolean) {
  return withMonth(userId, async (tx, challenge) => {
    if (!["AVAILABLE", "REPLACEMENT_AVAILABLE"].includes(challenge.state)) throw new UserError("The theme is fixed once a shortlist has been drawn.");
    await tx.update(monthlyChallenges).set({ themeDisabled: disabled, theme: null, themeId: null }).where(eq(monthlyChallenges.id, challenge.id));
  });
}

export function selectGame(userId: string, gameId: string) {
  return withMonth(userId, async (tx, challenge, prefs) => {
    nextState(challenge.state, "select");
    const [shortlist] = await tx.select().from(monthlyShortlists).where(and(eq(monthlyShortlists.challengeId, challenge.id), eq(monthlyShortlists.status, "open")));
    const [candidate] = shortlist ? await tx.select().from(monthlyCandidates).where(and(eq(monthlyCandidates.shortlistId, shortlist.id), eq(monthlyCandidates.gameId, gameId))) : [];
    if (!candidate) throw new UserError("That game is not on this month's shortlist.");
    // The world may have moved since the draw: the game could have been finished or excluded meanwhile.
    if (!(await eligibleIds({ userId, settings: prefs.settings, filters: [] }, tx)).includes(gameId)) {
      throw new UserError("That game is no longer eligible. Pick another from the shortlist.", "not_eligible");
    }
    const at = now();
    const [game] = await tx.select().from(games).where(eq(games.id, gameId));
    const ownership = await tx.select().from(gameOwnership).where(eq(gameOwnership.gameId, gameId));
    const eligibility: EligibilitySnapshot = {
      checkedAt: at.toISOString(), playHistory: game.playHistory, playHistorySource: game.playHistorySource, includeUnknownHistory: prefs.settings.selection.includeUnknownHistory,
      ownership: ownership.map((o) => ({ storefront: o.storefront, platform: o.platform, playtimeMinutes: o.playtimeMinutes })),
    };
    const baseline = await captureBaseline(gameId, at, tx);
    const playthrough = await startPlaying(tx, userId, gameId, { platform: ownership.find((o) => o.id === game.preferredOwnershipId)?.platform ?? ownership[0]?.platform, startedAt: at });
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${monthlyAttempts.sequence}), 0)::int` }).from(monthlyAttempts).where(eq(monthlyAttempts.challengeId, challenge.id));
    const [attempt] = await tx.insert(monthlyAttempts).values({
      userId, challengeId: challenge.id, gameId, playthroughId: playthrough.id, shortlistId: shortlist.id, sequence: last + 1, selectedAt: at,
      filters: shortlist.filters, theme: challenge.theme, eligibility, baseline,
    }).returning();
    await tx.update(monthlyShortlists).set({ status: "committed" }).where(eq(monthlyShortlists.id, shortlist.id));
    await move(tx, challenge, "select");
    return attempt;
  });
}

/* ───────── Reroll ───────── */

export type RerollStatus = { allowed: boolean; reason: string | null; needsConfirmation: boolean; deadline: Date | null };

export async function rerollStatus(challenge: Challenge, prefs: Prefs, q: Q = db): Promise<RerollStatus> {
  const no = (reason: string): RerollStatus => ({ allowed: false, reason, needsConfirmation: false, deadline: null });
  if (challenge.state !== "SHORTLIST_GENERATED" && challenge.state !== "ACTIVE") return no("There is nothing to reroll right now.");
  if (challenge.rerollUsedAt) return no("You have used this month's free reroll.");
  if (challenge.state === "SHORTLIST_GENERATED") return { allowed: true, reason: null, needsConfirmation: false, deadline: null };
  const attempt = await activeAttempt(q, challenge.id);
  if (!attempt) return no("There is nothing to reroll right now.");
  const { windowHours, maxMinutes } = prefs.settings.reroll;
  const deadline = new Date(attempt.selectedAt.getTime() + windowHours * 3_600_000);
  if (now() > deadline) return no(`The free reroll ends ${windowHours} hours after choosing a game.`);
  const played = await gamePlaytime(attempt.userId, attempt.gameId, { start: attempt.selectedAt, end: new Date(now().getTime() + 60_000) }, q);
  if (played.minutes >= maxMinutes) return no(`You have played for ${played.minutes} minutes. The free reroll is only for games you have barely started.`);
  if (await q.$count(completions, and(eq(completions.gameId, attempt.gameId), gte(completions.createdAt, attempt.selectedAt)))) return no("You have recorded a completion for this game.");
  return { allowed: true, reason: null, needsConfirmation: !(await hasAutomaticPlaytime(attempt.gameId, q)), deadline };
}

export function reroll(userId: string, input: { filters?: SelectionFilters; confirmedBarelyPlayed?: boolean }) {
  return withMonth(userId, async (tx, challenge, prefs) => {
    const status = await rerollStatus(challenge, prefs, tx);
    if (!status.allowed) throw new UserError(status.reason!, "reroll_refused");
    if (status.needsConfirmation && !input.confirmedBarelyPlayed) {
      throw new UserError(`Playtime is not tracked automatically for this game. Confirm that you have played for less than ${prefs.settings.reroll.maxMinutes} minutes.`, "confirm_playtime");
    }
    const [previous] = await tx.select().from(monthlyShortlists).where(eq(monthlyShortlists.challengeId, challenge.id)).orderBy(desc(monthlyShortlists.sequence)).limit(1);
    const attempt = await activeAttempt(tx, challenge.id);
    if (attempt) {
      await finishAttempt(tx, attempt, "rerolled", now());
      const keep = attempt.playthroughId && (await hasJournalOrSessions(tx, attempt.playthroughId));
      if (attempt.playthroughId && !keep) await tx.delete(playthroughs).where(eq(playthroughs.id, attempt.playthroughId));
      else if (attempt.playthroughId) await tx.update(playthroughs).set({ status: "paused" }).where(eq(playthroughs.id, attempt.playthroughId));
      await tx.update(games).set({ status: keep ? "paused" : attempt.eligibility.playHistory === "unplayed" ? "unplayed" : "unknown" }).where(eq(games.id, attempt.gameId));
    }
    await drawShortlist(tx, userId, challenge, prefs, input.filters ?? previous.filters, "reroll");
    await move(tx, challenge, "reroll", { rerollUsedAt: now() });
  });
}

/* ───────── Endings ───────── */

export function abandon(userId: string, input: { attemptId: string; reason: keyof typeof ABANDON_REASONS | null; note: string | null }) {
  return withMonth(userId, async (tx, challenge, prefs) => {
    nextState(challenge.state, "abandon");
    const attempt = await activeAttempt(tx, challenge.id);
    // Naming the attempt means a second click, or a stale tab, cannot abandon the replacement.
    if (!attempt || attempt.id !== input.attemptId) throw new UserError("That game is no longer the active Game of the Month.", "stale");
    const [game] = await tx.select({ title: games.title }).from(games).where(eq(games.id, attempt.gameId));
    await postCoins(tx, userId, {
      type: "abandonment", amount: -prefs.settings.economy.abandonCost, idempotencyKey: `abandon:${attempt.id}`,
      challengeId: challenge.id, attemptId: attempt.id, gameId: attempt.gameId, reason: `Abandoned ${game.title}`,
    });
    await finishAttempt(tx, attempt, "abandoned", now(), { abandonReason: input.reason, abandonNote: input.note });
    if (attempt.playthroughId) await tx.update(playthroughs).set({ status: "abandoned", endedAt: now() }).where(and(eq(playthroughs.id, attempt.playthroughId), inArray(playthroughs.status, ["playing", "paused"])));
    await tx.update(games).set({ status: "abandoned" }).where(eq(games.id, attempt.gameId));
    await move(tx, challenge, "abandon");
  });
}

/** Leaves the challenge without paying. The month closes; the game stays in ordinary tracking. */
export function stopMonth(userId: string, input: { reason: keyof typeof ABANDON_REASONS | null; note: string | null }) {
  return withMonth(userId, async (tx, challenge) => {
    nextState(challenge.state, "stop");
    const attempt = await activeAttempt(tx, challenge.id);
    if (attempt) await finishAttempt(tx, attempt, "stopped", now(), { abandonReason: input.reason, abandonNote: input.note });
    await tx.update(monthlyShortlists).set({ status: "expired" }).where(and(eq(monthlyShortlists.challengeId, challenge.id), eq(monthlyShortlists.status, "open")));
    await move(tx, challenge, "stop", { closedAt: now() });
  });
}

/** Called by the completion workflow. Returns null when the game is not the active Game of the Month. */
export async function completeActiveChallenge(tx: Tx, userId: string, gameId: string) {
  await lockUser(tx, userId);
  const [attempt] = await tx.select().from(monthlyAttempts).where(and(eq(monthlyAttempts.userId, userId), eq(monthlyAttempts.status, "active"), eq(monthlyAttempts.gameId, gameId)));
  if (!attempt) return null;
  const prefs = await getPrefs(userId, tx);
  const [challenge] = await tx.select().from(monthlyChallenges).where(eq(monthlyChallenges.id, attempt.challengeId)).for("update");
  if (challenge.month !== monthKey(now(), prefs.timezone)) {
    // Finished after midnight on the last day, before anything noticed the new month: the old month ends as it was.
    if (!challenge.endedAt) await endMonth(tx, challenge, prefs.timezone);
    return null;
  }
  await finishAttempt(tx, attempt, "completed", now());
  await move(tx, challenge, "complete", { completedAt: now() });
  const [game] = await tx.select({ title: games.title }).from(games).where(eq(games.id, gameId));
  const coins = await postCoins(tx, userId, {
    type: "completion_reward", amount: prefs.settings.economy.completionReward, maxBalance: prefs.settings.economy.maxBalance, idempotencyKey: `completion:${challenge.month}`,
    challengeId: challenge.id, attemptId: attempt.id, gameId, reason: `Completed ${game.title}`,
  });
  await notify(userId, { type: "challenge_completed", key: `completed:${challenge.month}`, title: `${game.title} is complete`, body: `Your Game of the Month for ${monthLabel(challenge.month)} is finished.`, url: `/month/${challenge.month.slice(0, 7)}` }, tx);
  if (coins.amount > 0) await notify(userId, { type: "coins_earned", key: `coins:${challenge.month}`, title: `You earned ${coins.amount} ${coins.amount === 1 ? "coin" : "coins"}`, body: `Your balance is now ${coins.balance}.`, url: "/month" }, tx);
  return { attemptId: attempt.id, challengeId: challenge.id, month: challenge.month, coins: coins.amount, balance: coins.balance };
}

/* ───────── Reading ───────── */

export async function getCurrent(userId: string, prefs: Prefs) {
  const challenge = await ensureMonth(userId, prefs);
  const theme = await activeTheme(db, userId, challenge);
  const attempts = await db.select({ attempt: monthlyAttempts, game: games }).from(monthlyAttempts).innerJoin(games, eq(games.id, monthlyAttempts.gameId))
    .where(eq(monthlyAttempts.challengeId, challenge.id)).orderBy(desc(monthlyAttempts.sequence));
  const current = attempts.find((a) => a.attempt.status === "active") ?? (challenge.state === "COMPLETED" ? attempts.find((a) => a.attempt.status === "completed") : challenge.state === "CLOSED" ? attempts.find((a) => a.attempt.status === "stopped") : undefined) ?? null;
  return { challenge, theme, attempts, current };
}

export async function getOpenShortlist(challengeId: string) {
  const [shortlist] = await db.select().from(monthlyShortlists).where(and(eq(monthlyShortlists.challengeId, challengeId), eq(monthlyShortlists.status, "open")));
  if (!shortlist) return null;
  const candidates = await db.select({ candidate: monthlyCandidates, game: games }).from(monthlyCandidates).innerJoin(games, eq(games.id, monthlyCandidates.gameId))
    .where(eq(monthlyCandidates.shortlistId, shortlist.id)).orderBy(asc(monthlyCandidates.position));
  return { shortlist, candidates };
}

export async function poolPreview(userId: string, prefs: Prefs, filters: SelectionFilters) {
  const challenge = await ensureMonth(userId, prefs);
  const theme = await activeTheme(db, userId, challenge);
  const count = await eligibleCount({ userId, settings: prefs.settings, filters: [filters, theme?.filters] });
  return { count, suggestions: count === 0 ? await suggestRelaxations(userId, prefs.settings, filters, theme?.filters ?? null) : [] };
}

export async function abandonSummary(attempt: Attempt) {
  const range = { start: attempt.selectedAt, end: new Date(now().getTime() + 60_000) };
  const [time, entries] = await Promise.all([
    gamePlaytime(attempt.userId, attempt.gameId, range),
    db.$count(journalEntries, and(eq(journalEntries.gameId, attempt.gameId), isNull(journalEntries.deletedAt), gte(journalEntries.entryAt, attempt.selectedAt))),
  ]);
  return { minutes: time.minutes, estimated: time.estimated, entries };
}

export async function monthActivity(userId: string, month: MonthKey, tz: string, gameIds: string[]) {
  const { start, end } = monthBounds(month, tz);
  if (!gameIds.length) return { entries: 0, screenshots: 0 };
  const [entries, shots] = await Promise.all([
    db.$count(journalEntries, and(eq(journalEntries.userId, userId), inArray(journalEntries.gameId, gameIds), isNull(journalEntries.deletedAt), gte(journalEntries.entryAt, start), lt(journalEntries.entryAt, end))),
    db.$count(screenshots, and(eq(screenshots.userId, userId), inArray(screenshots.gameId, gameIds), ne(screenshots.status, "dismissed"), gte(screenshots.capturedAt, start), lt(screenshots.capturedAt, end))),
  ]);
  return { entries, screenshots: shots };
}
