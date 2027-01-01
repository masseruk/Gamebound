import { and, eq, inArray, isNull, or, lt, sql } from "drizzle-orm";
import { db, type Q } from "@/db";
import { gameMetadata, gameOverrides, gameOwnGenres, games, ownGenres, type Game } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { normalizeTitle, sortTitle } from "@/modules/library/normalize";
import { setGenres } from "./genres";
import { METADATA_FIELDS, type GameMetadata, type MetadataField } from "./types";

/** Best first. A field comes from the first source that has it. */
const PRIORITY = ["igdb", "steam", "gog", "epic", "romm", "manual"];
/** Store art is made for these two shapes, so it is preferred over IGDB's for pictures. */
const ART_PRIORITY = ["steam", "gog", "epic", "igdb", "romm", "manual"];
/** Whether something is a demo or DLC is a fact about the store item, so the store decides. */
const KIND_PRIORITY = ["steam", "epic", "gog", "romm", "igdb", "manual"];
const ARRAYS = new Set(["developers", "publishers", "genres", "themes", "modes", "platforms", "franchises", "countries"]);

export async function saveMetadata(gameId: string, provider: string, data: GameMetadata, q: Q = db) {
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)));
  await q.insert(gameMetadata).values({ gameId, provider, data: clean, fetchedAt: new Date() }).onConflictDoUpdate({
    target: [gameMetadata.gameId, gameMetadata.provider],
    // Merge, so a library sync that knows only the title does not erase richer data from the same store.
    set: { data: sql`${gameMetadata.data} || excluded.data`, fetchedAt: new Date() },
  });
}

/** Rebuilds the effective values from what the providers said, with the user's corrections on top. */
export async function resolveMetadata(gameId: string, q: Q = db) {
  const [values, own] = await Promise.all([metadataWithoutOwnGenres(gameId, q), q.select({ name: ownGenres.name }).from(gameOwnGenres).innerJoin(ownGenres, eq(ownGenres.id, gameOwnGenres.genreId)).where(eq(gameOwnGenres.gameId, gameId)).orderBy(ownGenres.name)]);
  const listed = new Set(values.genres?.map((g) => g.toLowerCase()));
  values.genres = [...(values.genres ?? []), ...own.map((o) => o.name).filter((n) => !listed.has(n.toLowerCase()))];
  const [before] = await q.select({ coverUrl: games.coverUrl, bannerUrl: games.bannerUrl }).from(games).where(eq(games.id, gameId));
  if (before && (before.coverUrl !== values.coverUrl || before.bannerUrl !== values.bannerUrl)) values.accent = null;
  await q.update(games).set(values).where(eq(games.id, gameId));
}
export async function metadataWithoutOwnGenres(gameId: string, q: Q = db) {
  const [sources, overrides] = await Promise.all([
    q.select().from(gameMetadata).where(eq(gameMetadata.gameId, gameId)),
    q.select().from(gameOverrides).where(eq(gameOverrides.gameId, gameId)),
  ]);
  return effectiveMetadata(new Map(sources.map((s) => [s.provider, s.data as GameMetadata])), new Map(overrides.map((o) => [o.field, o.value])));
}
export function effectiveMetadata(by: Map<string, GameMetadata>, locked = new Map<string, unknown>()): Partial<Game> {
  const pick = <K extends keyof GameMetadata>(field: K): GameMetadata[K] | undefined => {
    if (locked.has(field)) return (locked.get(field) ?? undefined) as GameMetadata[K];
    const order = field === "coverUrl" || field === "bannerUrl" ? ART_PRIORITY : field === "kind" ? KIND_PRIORITY : PRIORITY;
    for (const p of order) { const v = by.get(p)?.[field]; if (v !== undefined && v !== null) return v; }
    return undefined;
  };
  const values: Record<string, unknown> = {};
  for (const field of METADATA_FIELDS) values[field] = pick(field) ?? (ARRAYS.has(field) ? [] : null);
  const title = (values.title as string | null)?.trim();
  if (title) Object.assign(values, { title, sortTitle: sortTitle(title), normalizedTitle: normalizeTitle(title) });
  else delete values.title;
  values.kind ??= "game";
  values.releaseYear = values.releaseDate ? Number(String(values.releaseDate).slice(0, 4)) : (pick("releaseYear") ?? null);
  if (!locked.has("coverUrl")) values.coverUrl = joinArt(ART_PRIORITY.map((p) => by.get(p)?.coverUrl));
  if (!locked.has("bannerUrl")) values.bannerUrl = joinArt(ART_PRIORITY.map((p) => by.get(p)?.bannerUrl));
  return values as Partial<Game>;
}
const joinArt = (list: (string | undefined)[]) => [...new Set(list.flatMap((x) => x?.split("\n") ?? []).filter(Boolean))].join("\n") || null;

/** Correcting a field also locks it. */
export async function setOverrides(userId: string, gameId: string, changes: Partial<Record<MetadataField, unknown>>) {
  await db.transaction(async (tx) => {
    await assertOwn(userId, gameId, tx);
    for (const [field, value] of Object.entries(changes)) {
      if (field === "genres") { await setGenres(userId, gameId, (value ?? []) as string[], tx); continue; }
      await tx.insert(gameOverrides).values({ gameId, field, value: value ?? null }).onConflictDoUpdate({ target: [gameOverrides.gameId, gameOverrides.field], set: { value: value ?? null, updatedAt: new Date() } });
    }
    await resolveMetadata(gameId, tx);
  });
}
export async function unlockFields(userId: string, gameId: string, fields: MetadataField[]) {
  await db.transaction(async (tx) => {
    await assertOwn(userId, gameId, tx);
    await tx.delete(gameOverrides).where(and(eq(gameOverrides.gameId, gameId), inArray(gameOverrides.field, fields)));
    await resolveMetadata(gameId, tx);
  });
}
async function assertOwn(userId: string, gameId: string, q: Q) {
  const [g] = await q.select({ id: games.id }).from(games).where(and(eq(games.id, gameId), eq(games.userId, userId)));
  if (!g) throw new UserError("That game is not in your library.");
}
export const lockedFields = async (gameId: string) => (await db.select({ f: gameOverrides.field }).from(gameOverrides).where(eq(gameOverrides.gameId, gameId))).map((r) => r.f);
export const metadataSources = (gameId: string) => db.select().from(gameMetadata).where(eq(gameMetadata.gameId, gameId));

/** Users who have games that were never looked up, or that an update wants looked up again. */
export const usersWithUncheckedGames = async () => (await db.selectDistinct({ id: games.userId }).from(games).where(and(isNull(games.deletedAt), isNull(games.metadataCheckedAt)))).map((r) => r.id);

/** Games never checked, then those checked longest ago. */
export const gamesNeedingMetadata = (userId: string, limit: number) => db.select().from(games)
  .where(and(eq(games.userId, userId), isNull(games.deletedAt), or(isNull(games.metadataCheckedAt), lt(games.metadataCheckedAt, new Date(Date.now() - 60 * 86_400_000)))))
  .orderBy(sql`${games.metadataCheckedAt} asc nulls first`).limit(limit);
