import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type Q, type Tx } from "@/db";
import { completions, duplicateSuggestions, gameOwnership, games, gamingSessions, playtimeSnapshots, type Storefront } from "@/db/schema";
import { now } from "@/lib/clock";
import { effectiveMetadata, resolveMetadata, saveMetadata } from "@/modules/metadata/service";
import type { GameMetadata } from "@/modules/metadata/types";
import { guessKind, normalizeTitle, sortTitle } from "./normalize";

export type LibraryItem = {
  externalId: string;
  title: string;
  platform: string;
  /** Null when the source does not report playtime. Zero means the source says zero. */
  playtimeMinutes: number | null;
  recentMinutes?: number | null;
  lastPlayedAt?: Date | null;
  hasAchievements?: boolean | null;
  region?: string | null;
  revision?: string | null;
  metadata?: GameMetadata;
  raw?: Record<string, unknown>;
};
export type ImportResult = { added: number; updated: number; removed: number; newGameIds: string[] };

const PC_STORES = new Set<Storefront>(["steam", "epic", "gog"]);

/**
 * Works out play history from every copy of a game. One copy with playtime means it was played; it counts as
 * unplayed only when every copy says so. Anything less is "unknown". The user's own answer is never changed.
 */
export async function refreshPlayHistory(gameIds: string[], q: Q = db) {
  if (!gameIds.length) return;
  const own = sql`from ${gameOwnership} o where o.game_id = ${games.id}`;
  await q.update(games).set({
    playHistory: sql`case
      when exists (select 1 from ${gamingSessions} x where x.game_id = ${games.id}) or exists (select 1 from ${completions} x where x.game_id = ${games.id}) then 'played'
      when exists (select 1 ${own} and (o.playtime_minutes > 0 or o.last_played_at is not null)) then 'played'
      when not exists (select 1 ${own} and o.playtime_minutes is null) and exists (select 1 ${own}) then 'unplayed'
      else 'unknown' end`,
  }).where(and(inArray(games.id, gameIds), eq(games.playHistorySource, "auto"), sql`not (${games.playHistory} = 'played' and ${games.status} not in ('unplayed','unknown'))`));
  await q.update(games).set({ status: sql`case when ${games.playHistory} = 'unplayed' then 'unplayed' else 'unknown' end` })
    .where(and(inArray(games.id, gameIds), eq(games.playHistorySource, "auto"), inArray(games.status, ["unplayed", "unknown"])));
}

export async function recordPlaytime(tx: Tx, own: { id: string; gameId: string; userId: string; playtimeMinutes: number | null }, minutes: number | null, first: boolean) {
  if (minutes === null || (!first && own.playtimeMinutes === minutes)) return;
  // A total that shrinks is a correction on the platform's side, not negative play.
  const delta = first || own.playtimeMinutes === null ? null : Math.max(0, minutes - own.playtimeMinutes);
  await tx.insert(playtimeSnapshots).values({ ownershipId: own.id, gameId: own.gameId, userId: own.userId, minutes, delta, capturedAt: now() });
}

export async function importItems(userId: string, storefront: Storefront, items: LibraryItem[], options: {
  /** True when the list is the whole library, so anything missing from it is no longer owned. */
  complete: boolean;
  onProgress?: (processed: number) => Promise<unknown>;
}): Promise<ImportResult> {
  const result: ImportResult = { added: 0, updated: 0, removed: 0, newGameIds: [] };
  const unique = [...new Map(items.map((i) => [i.externalId, i])).values()];
  const started = now();
  const existing = new Map((await db.select().from(gameOwnership).where(and(eq(gameOwnership.userId, userId), eq(gameOwnership.storefront, storefront)))).map((o) => [o.externalId, o]));
  const catalogue = await db.select({ id: games.id, normalized: games.normalizedTitle, igdbId: games.igdbId, kind: games.kind, year: games.releaseYear }).from(games).where(and(eq(games.userId, userId), isNull(games.deletedAt)));
  const owned = await db.select({ gameId: gameOwnership.gameId, storefront: gameOwnership.storefront, platform: gameOwnership.platform }).from(gameOwnership).where(eq(gameOwnership.userId, userId));
  const copies = new Map<string, { storefront: Storefront; platform: string }[]>();
  for (const o of owned) copies.set(o.gameId, [...(copies.get(o.gameId) ?? []), o]);
  const byIgdb = new Map(catalogue.filter((g) => g.igdbId).map((g) => [g.igdbId!, g]));
  const byTitle = new Map<string, typeof catalogue>();
  for (const g of catalogue) byTitle.set(g.normalized, [...(byTitle.get(g.normalized) ?? []), g]);

  /** Only certain matches join an existing game. Everything else is left for the duplicate review. */
  const findGame = (item: LibraryItem, kind: string) => {
    const igdb = item.metadata?.igdbId;
    if (igdb && byIgdb.has(igdb)) return byIgdb.get(igdb)!.id;
    for (const g of byTitle.get(normalizeTitle(item.title)) ?? []) {
      if (g.kind !== kind || (g.igdbId && igdb && g.igdbId !== igdb)) continue;
      const year = item.metadata?.releaseYear;
      if (year && g.year && Math.abs(year - g.year) > 1) continue;
      const has = copies.get(g.id) ?? [];
      if (storefront === "romm" ? has.some((c) => c.storefront === "romm" && c.platform === item.platform)
        : PC_STORES.has(storefront) && !has.some((c) => c.storefront === storefront) && has.some((c) => PC_STORES.has(c.storefront))) return g.id;
    }
    return null;
  };

  const touched: string[] = [];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    await db.transaction(async (tx) => {
      for (const item of chunk) {
        const title = item.title.trim().slice(0, 500) || `Untitled (${item.externalId})`;
        const metadata: GameMetadata = { kind: guessKind(title), ...item.metadata, title };
        const facts = {
          title, platform: item.platform, playtimeMinutes: item.playtimeMinutes, recentMinutes: item.recentMinutes ?? null, lastPlayedAt: item.lastPlayedAt ?? null,
          region: item.region ?? null, revision: item.revision ?? null, raw: item.raw ?? null, status: "owned" as const, removedAt: null, lastSeenAt: started,
          ...(item.hasAchievements == null ? {} : { hasAchievements: item.hasAchievements }),
        };
        const before = existing.get(item.externalId);
        if (before) {
          await tx.update(gameOwnership).set({ ...facts, playtimeMinutes: facts.playtimeMinutes ?? before.playtimeMinutes, lastPlayedAt: facts.lastPlayedAt ?? before.lastPlayedAt }).where(eq(gameOwnership.id, before.id));
          await recordPlaytime(tx, before, item.playtimeMinutes, false);
          if (before.title !== title || before.status === "removed") {
            await saveMetadata(before.gameId, storefront, metadata, tx);
            await resolveMetadata(before.gameId, tx);
          }
          if (before.title !== title || before.status === "removed" || before.playtimeMinutes !== facts.playtimeMinutes) result.updated++;
          touched.push(before.gameId);
          continue;
        }
        let gameId = findGame(item, metadata.kind!);
        const isNew = !gameId;
        if (!gameId) {
          const normalized = normalizeTitle(title);
          const [game] = await tx.insert(games).values({ ...effectiveMetadata(new Map([[storefront, metadata]])), userId, title, sortTitle: sortTitle(title), normalizedTitle: normalized, kind: metadata.kind, igdbId: metadata.igdbId ?? null }).returning({ id: games.id });
          gameId = game.id;
          const row = { id: gameId, normalized, igdbId: metadata.igdbId ?? null, kind: metadata.kind!, year: metadata.releaseYear ?? null };
          byTitle.set(normalized, [...(byTitle.get(normalized) ?? []), row]);
          if (row.igdbId) byIgdb.set(row.igdbId, row);
          result.newGameIds.push(gameId);
        }
        const [own] = await tx.insert(gameOwnership).values({ userId, gameId, storefront, externalId: item.externalId, ...facts, firstSeenAt: started }).returning();
        copies.set(gameId, [...(copies.get(gameId) ?? []), { storefront, platform: item.platform }]);
        await recordPlaytime(tx, own, item.playtimeMinutes, true);
        await saveMetadata(gameId, storefront, metadata, tx);
        if (!isNew) await resolveMetadata(gameId, tx);
        touched.push(gameId);
        result.added++;
      }
    });
    await options.onProgress?.(Math.min(unique.length, i + 100));
  }
  if (options.complete && unique.length) {
    const seen = new Set(unique.map((i) => i.externalId));
    const gone = [...existing.values()].filter((o) => o.status === "owned" && !seen.has(o.externalId));
    for (let i = 0; i < gone.length; i += 500) {
      await db.update(gameOwnership).set({ status: "removed", removedAt: now() }).where(inArray(gameOwnership.id, gone.slice(i, i + 500).map((o) => o.id)));
    }
    result.removed = gone.length;
  }
  for (let i = 0; i < touched.length; i += 500) await refreshPlayHistory(touched.slice(i, i + 500));
  // The database plans its searches from statistics it refreshes only now and then. After a large import they are badly out of date.
  if (result.added >= 200) await db.execute(sql`analyze ${games}, ${gameOwnership}, ${playtimeSnapshots}`);
  return result;
}

/** Remembered so the same two games are not joined again after the user pulled them apart. */
export async function wereSeparated(a: string, b: string, q: Q = db) {
  const [x, y] = [a, b].sort();
  return (await q.$count(duplicateSuggestions, and(eq(duplicateSuggestions.gameA, x), eq(duplicateSuggestions.gameB, y), eq(duplicateSuggestions.status, "dismissed")))) > 0;
}
