import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, type Q, type Tx } from "@/db";
import { filterPresets, gameOverrides, gameOwnGenres, games, monthlyThemes, ownGenres } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { metadataWithoutOwnGenres, resolveMetadata } from "./service";

/*
 * Genres the user made up sit beside the ones from IGDB and the shops instead of replacing them.
 * So a synchronisation can still improve the rest, and renaming or deleting one reaches every game at once.
 */
const key = (s: string) => s.trim().toLowerCase();
const clean = (names: string[]) => [...new Map(names.map((n) => n.trim().replace(/\s+/g, " ").slice(0, 60)).filter(Boolean).map((n) => [key(n), n])).values()];
const keys = (names: string[]) => sql`array[${sql.join(names.map((n) => sql`${key(n)}`), sql`, `)}]::text[]`;

/** Spellings already used in the library, so that "rpg" joins "RPG" rather than standing next to it. */
async function inLibrary(userId: string, q: Q = db) {
  const rows = (await q.execute(sql`select distinct v from ${games}, unnest(${games.genres}) v where ${games.userId} = ${userId} and ${games.deletedAt} is null`)).rows as { v: string }[];
  return new Map(rows.map((r) => [key(r.v), r.v]));
}
async function ensure(userId: string, names: string[], q: Q) {
  const list = clean(names);
  if (!list.length) return [];
  const known = await inLibrary(userId, q);
  await q.insert(ownGenres).values(list.map((n) => ({ userId, name: known.get(key(n)) ?? n }))).onConflictDoNothing();
  return q.select().from(ownGenres).where(and(eq(ownGenres.userId, userId), sql`lower(${ownGenres.name}) = any(${keys(list)})`));
}

export const listOwnGenres = async (userId: string) => (await db.execute(sql`
  select o.id, o.name, count(g.id)::int as count from ${ownGenres} o
  left join ${gameOwnGenres} l on l.genre_id = o.id left join ${games} g on g.id = l.game_id and g.deleted_at is null
  where o.user_id = ${userId} group by o.id order by lower(o.name)`)).rows as { id: string; name: string; count: number }[];

export async function saveGenre(userId: string, input: { id?: string; name: string }) {
  const [name] = clean([input.name]);
  if (!name) throw new UserError("Give the genre a name.");
  await db.transaction(async (tx) => {
    const own = await tx.select().from(ownGenres).where(eq(ownGenres.userId, userId)).for("update"), current = own.find((g) => g.id === input.id);
    if (input.id && !current) throw new UserError("That genre no longer exists.");
    const taken = own.some((g) => g.id !== input.id && key(g.name) === key(name)) || (key(name) !== key(current?.name ?? "") && (await inLibrary(userId, tx)).has(key(name)));
    if (taken) throw new UserError(`${name} is already in your library. You can add it to games as it is.`, "exists");
    if (!current) { await tx.insert(ownGenres).values({ userId, name }); return; }
    await tx.update(ownGenres).set({ name }).where(eq(ownGenres.id, current.id));
    await renameInFilters(tx, userId, current.name, name);
    await refresh(tx, await linked(tx, current.id));
  });
}
export async function deleteGenre(userId: string, id: string) {
  await db.transaction(async (tx) => {
    const games = await linked(tx, id), [gone] = await tx.delete(ownGenres).where(and(eq(ownGenres.id, id), eq(ownGenres.userId, userId))).returning();
    if (gone) await refresh(tx, games);
  });
}
const linked = async (tx: Tx, id: string) => (await tx.select({ id: gameOwnGenres.gameId }).from(gameOwnGenres).where(eq(gameOwnGenres.genreId, id))).map((r) => r.id);
const refresh = async (tx: Tx, gameIds: string[]) => { for (const id of gameIds) await resolveMetadata(id, tx); };

/** Saved filters and themes name genres, so a rename has to reach them or they would quietly match nothing. */
async function renameInFilters(tx: Tx, userId: string, from: string, to: string) {
  const swap = (filters: Record<string, unknown>) => {
    let changed = false;
    const next = Object.fromEntries(Object.entries(filters).map(([k, v]) => {
      if (!["genre", "genres", "excludedGenres"].includes(k) || !Array.isArray(v) || !v.some((x) => key(String(x)) === key(from))) return [k, v];
      changed = true;
      return [k, v.map((x) => (key(String(x)) === key(from) ? to : x))];
    }));
    return changed ? next : null;
  };
  for (const table of [filterPresets, monthlyThemes]) {
    for (const row of await tx.select({ id: table.id, filters: table.filters }).from(table).where(eq(table.userId, userId))) {
      const next = swap(row.filters as Record<string, unknown>);
      if (next) await tx.update(table).set({ filters: next as never }).where(eq(table.id, row.id));
    }
  }
}

/** Adds genres to many games and takes nothing away. */
export async function addGenres(userId: string, gameIds: string[], names: string[]) {
  await db.transaction(async (tx) => {
    const genres = await ensure(userId, names, tx);
    const own = (await tx.select({ id: games.id }).from(games).where(and(eq(games.userId, userId), inArray(games.id, gameIds), isNull(games.deletedAt)))).map((r) => r.id);
    if (!genres.length || !own.length) return;
    await tx.insert(gameOwnGenres).values(own.flatMap((gameId) => genres.map((g) => ({ gameId, genreId: g.id })))).onConflictDoNothing();
    for (const g of genres) await tx.update(games).set({ genres: sql`${games.genres} || ${g.name}::text` })
      .where(and(inArray(games.id, own), sql`not exists (select 1 from unnest(${games.genres}) v where lower(v) = ${key(g.name)})`));
  });
}

/** The full list for one game, as typed on its page. New words become the user's own; the rest is only locked if it really changed. */
export async function setGenres(userId: string, gameId: string, names: string[], tx: Tx) {
  const wanted = clean(names), base = (await metadataWithoutOwnGenres(gameId, tx)).genres ?? [], known = await inLibrary(userId, tx);
  const has = (list: string[], n: string) => list.some((x) => key(x) === key(n));
  const mine = await tx.select().from(ownGenres).where(eq(ownGenres.userId, userId)), links = new Set((await tx.select({ id: gameOwnGenres.genreId }).from(gameOwnGenres).where(eq(gameOwnGenres.gameId, gameId))).map((r) => r.id));
  const isMine = (n: string) => { const g = mine.find((m) => key(m.name) === key(n)); return g ? !has(base, n) || links.has(g.id) : !known.has(key(n)) && !has(base, n); };
  const genres = await ensure(userId, wanted.filter(isMine), tx), rest = wanted.filter((n) => has(base, n) || !isMine(n)).map((n) => base.find((b) => key(b) === key(n)) ?? known.get(key(n)) ?? n);
  await tx.delete(gameOwnGenres).where(eq(gameOwnGenres.gameId, gameId));
  if (genres.length) await tx.insert(gameOwnGenres).values(genres.map((g) => ({ gameId, genreId: g.id })));
  if (rest.length !== base.length || rest.some((n) => !has(base, n))) await tx.insert(gameOverrides).values({ gameId, field: "genres", value: rest })
    .onConflictDoUpdate({ target: [gameOverrides.gameId, gameOverrides.field], set: { value: rest, updatedAt: new Date() } });
}
export const ownGenreNames = async (userId: string) => (await db.select({ name: ownGenres.name }).from(ownGenres).where(eq(ownGenres.userId, userId)).orderBy(asc(sql`lower(${ownGenres.name})`))).map((r) => r.name);
