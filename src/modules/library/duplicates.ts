import { alias } from "drizzle-orm/pg-core";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import {
  achievements, achievementSnapshots, awardNominations, coinTransactions, collectionGames, completions, duplicateSuggestions, gameMetadata, gameOverrides, gameOwnership, gameOwnGenres, games, gameTags,
  gamingSessions, journalEntries, monthlyAttempts, monthlyCandidates, playthroughs, playtimeAdjustments, playtimeSnapshots, reviews, screenshots,
} from "@/db/schema";
import { UserError } from "@/lib/errors";
import { resolveMetadata, saveMetadata } from "@/modules/metadata/service";
import type { GameMetadata } from "@/modules/metadata/types";
import { refreshPlayHistory } from "./importer";
import { editionWords, normalizeTitle, sortTitle, titleSimilarity, withoutEdition } from "./normalize";

/** Compares titles that share a first word or look alike without edition words. Suggestions only; nothing is merged here. */
export async function findDuplicates(userId: string) {
  const rows = await db.select({ id: games.id, title: games.normalizedTitle, year: games.releaseYear, igdbId: games.igdbId }).from(games)
    .where(and(eq(games.userId, userId), isNull(games.deletedAt), eq(games.kind, "game")));
  const known = new Set((await db.select({ a: duplicateSuggestions.gameA, b: duplicateSuggestions.gameB }).from(duplicateSuggestions).where(eq(duplicateSuggestions.userId, userId))).map((p) => p.a + p.b));
  const buckets = new Map<string, typeof rows>();
  const put = (key: string, row: (typeof rows)[number]) => { const b = buckets.get(key); if (b) b.push(row); else buckets.set(key, [row]); };
  for (const r of rows) {
    const base = withoutEdition(r.title) || r.title;
    put(`w:${base.split(" ").slice(0, 2).join(" ")}`, r);
    put(`c:${base.replace(/ /g, "").slice(0, 8)}`, r);
  }
  const found = new Map<string, typeof duplicateSuggestions.$inferInsert>();
  for (const bucket of buckets.values()) {
    if (bucket.length > 400) continue;
    for (let i = 0; i < bucket.length; i++) for (let j = i + 1; j < bucket.length; j++) {
      const [x, y] = [bucket[i], bucket[j]].sort((p, q) => (p.id < q.id ? -1 : 1));
      const key = x.id + y.id;
      if (x.id === y.id || known.has(key) || found.has(key) || (x.igdbId && y.igdbId && x.igdbId !== y.igdbId)) continue;
      const same = x.title === y.title;
      const editions = editionWords(x.title).join() !== editionWords(y.title).join();
      const score = titleSimilarity(withoutEdition(x.title) || x.title, withoutEdition(y.title) || y.title);
      if (score < 0.8) continue;
      const years = x.year && y.year && Math.abs(x.year - y.year) > 1 ? ` Released in ${x.year} and ${y.year}.` : "";
      const reason = (same ? "The titles are the same." : editions ? "The titles match apart from the edition. These may be different versions." : "The titles are very similar.") + years;
      found.set(key, { userId, gameA: x.id, gameB: y.id, score: Math.max(0.1, score - (editions ? 0.15 : 0) - (years ? 0.2 : 0)), reason });
    }
  }
  const values = [...found.values()];
  for (let i = 0; i < values.length; i += 500) await db.insert(duplicateSuggestions).values(values.slice(i, i + 500)).onConflictDoNothing();
  return values.length;
}

export async function listSuggestions(userId: string, limit = 50) {
  const a = alias(games, "a"), b = alias(games, "b");
  return db.select({ id: duplicateSuggestions.id, score: duplicateSuggestions.score, reason: duplicateSuggestions.reason, a, b }).from(duplicateSuggestions)
    .innerJoin(a, eq(a.id, duplicateSuggestions.gameA)).innerJoin(b, eq(b.id, duplicateSuggestions.gameB))
    .where(and(eq(duplicateSuggestions.userId, userId), eq(duplicateSuggestions.status, "pending"), isNull(a.deletedAt), isNull(b.deletedAt)))
    .orderBy(desc(duplicateSuggestions.score)).limit(limit);
}
export const dismissSuggestion = (userId: string, id: string) =>
  db.update(duplicateSuggestions).set({ status: "dismissed" }).where(and(eq(duplicateSuggestions.id, id), eq(duplicateSuggestions.userId, userId)));

/** Everything recorded against `sourceId` moves to `targetId`. The emptied record is kept, marked as deleted. */
export const mergeGames = (userId: string, targetId: string, sourceId: string) => db.transaction((tx) => mergeInto(tx, userId, targetId, sourceId));

export async function mergeInto(tx: Tx, userId: string, targetId: string, sourceId: string) {
  if (targetId === sourceId) throw new UserError("Choose two different games.");
  const rows = await tx.select().from(games).where(and(eq(games.userId, userId), inArray(games.id, [targetId, sourceId]), isNull(games.deletedAt))).orderBy(games.id).for("update");
  const target = rows.find((g) => g.id === targetId), source = rows.find((g) => g.id === sourceId);
  if (!target || !source) throw new UserError("One of those games no longer exists.");

  // Playthrough numbers restart after the target's, and only one playthrough can be live.
  const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${playthroughs.number}), 0)::int` }).from(playthroughs).where(eq(playthroughs.gameId, targetId));
  const live = await tx.$count(playthroughs, and(eq(playthroughs.gameId, targetId), inArray(playthroughs.status, ["playing", "paused"])));
  if (live) await tx.update(playthroughs).set({ status: "abandoned", endedAt: new Date() }).where(and(eq(playthroughs.gameId, sourceId), inArray(playthroughs.status, ["playing", "paused"])));
  await tx.update(playthroughs).set({ gameId: targetId, number: sql`${playthroughs.number} + ${last}` }).where(eq(playthroughs.gameId, sourceId));

  for (const table of [gameOwnership, gamingSessions, playtimeSnapshots, playtimeAdjustments, achievements, achievementSnapshots, completions, reviews, monthlyAttempts, journalEntries, screenshots, awardNominations, coinTransactions]) {
    await tx.update(table).set({ gameId: targetId }).where(eq(table.gameId, sourceId));
  }
  await tx.execute(sql`insert into ${gameTags} select ${targetId}::uuid, tag_id from ${gameTags} where game_id = ${sourceId} on conflict do nothing`);
  await tx.execute(sql`insert into ${gameOwnGenres} select ${targetId}::uuid, genre_id from ${gameOwnGenres} where game_id = ${sourceId} on conflict do nothing`);
  await tx.execute(sql`insert into ${collectionGames} (collection_id, game_id, added_at) select collection_id, ${targetId}::uuid, added_at from ${collectionGames} where game_id = ${sourceId} on conflict do nothing`);
  await tx.execute(sql`update ${monthlyCandidates} c set game_id = ${targetId} where game_id = ${sourceId} and not exists (select 1 from ${monthlyCandidates} x where x.shortlist_id = c.shortlist_id and x.game_id = ${targetId})`);
  await tx.execute(sql`insert into ${gameMetadata} (game_id, provider, data, fetched_at) select ${targetId}::uuid, provider, data, fetched_at from ${gameMetadata} where game_id = ${sourceId} on conflict do nothing`);
  await tx.execute(sql`insert into ${gameOverrides} (game_id, field, value, updated_at) select ${targetId}::uuid, field, value, updated_at from ${gameOverrides} where game_id = ${sourceId} on conflict do nothing`);

  await tx.update(games).set({ deletedAt: new Date() }).where(eq(games.id, sourceId));
  // Having played either copy means the game has been played.
  const manual = [target, source].filter((g) => g.playHistorySource === "manual");
  const history = [target, source].some((g) => g.playHistory === "played") ? "played" : manual[0]?.playHistory;
  const rank = ["unknown", "unplayed", "paused", "abandoned", "playing", "replaying", "completed", "fully_completed"];
  await tx.update(games).set({
    igdbId: target.igdbId ?? source.igdbId, challengeExcluded: target.challengeExcluded || source.challengeExcluded, hideMemories: target.hideMemories || source.hideMemories,
    status: rank.indexOf(source.status) > rank.indexOf(target.status) ? source.status : target.status,
    notes: [target.notes, source.notes].filter(Boolean).join("\n\n") || null,
    ...(manual.length ? { playHistory: history, playHistorySource: "manual" as const } : {}),
  }).where(eq(games.id, targetId));
  await tx.delete(duplicateSuggestions).where(and(eq(duplicateSuggestions.userId, userId), sql`(${duplicateSuggestions.gameA} = ${sourceId} or ${duplicateSuggestions.gameB} = ${sourceId})`));
  await resolveMetadata(targetId, tx);
  await refreshPlayHistory([targetId], tx);
}

/** Moves one copy out into a game of its own, with its imported playtime and achievements. */
export async function separateOwnership(userId: string, ownershipId: string) {
  return db.transaction(async (tx) => {
    const [own] = await tx.select().from(gameOwnership).where(and(eq(gameOwnership.id, ownershipId), eq(gameOwnership.userId, userId)));
    if (!own) throw new UserError("That copy no longer exists.");
    if ((await tx.$count(gameOwnership, eq(gameOwnership.gameId, own.gameId))) < 2) throw new UserError("This is the only copy, so there is nothing to separate.");
    const [stored] = await tx.select().from(gameMetadata).where(and(eq(gameMetadata.gameId, own.gameId), eq(gameMetadata.provider, own.storefront)));
    const [game] = await tx.insert(games).values({ userId, title: own.title, sortTitle: sortTitle(own.title), normalizedTitle: normalizeTitle(own.title) }).returning({ id: games.id });
    await tx.update(gameOwnership).set({ gameId: game.id }).where(eq(gameOwnership.id, own.id));
    await tx.update(playtimeSnapshots).set({ gameId: game.id }).where(eq(playtimeSnapshots.ownershipId, own.id));
    await tx.update(achievements).set({ gameId: game.id }).where(eq(achievements.ownershipId, own.id));
    await saveMetadata(game.id, own.storefront, { ...((stored?.data as GameMetadata) ?? {}), title: own.title }, tx);
    await tx.update(games).set({ preferredOwnershipId: null }).where(and(eq(games.id, own.gameId), eq(games.preferredOwnershipId, own.id)));
    await resolveMetadata(game.id, tx);
    const [a, b] = [own.gameId, game.id].sort();
    await tx.insert(duplicateSuggestions).values({ userId, gameA: a, gameB: b, score: 1, reason: "Separated by you.", status: "dismissed" })
      .onConflictDoUpdate({ target: [duplicateSuggestions.gameA, duplicateSuggestions.gameB], set: { status: "dismissed" } });
    await refreshPlayHistory([game.id, own.gameId], tx);
    return game.id;
  });
}
