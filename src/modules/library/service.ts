import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, not, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  collectionGames, collections, filterPresets, gameOwnership, games, gameTags, monthlyAttempts, reviews, tags, type GameStatus,
} from "@/db/schema";
import { UserError } from "@/lib/errors";
import { coreRules } from "@/modules/challenge/eligibility";
import { addGenres, ownGenreNames } from "@/modules/metadata/genres";
import { resolveMetadata, saveMetadata } from "@/modules/metadata/service";
import type { GameMetadata } from "@/modules/metadata/types";
import { enqueue } from "@/modules/jobs/service";
import type { Settings } from "@/modules/settings/schema";
import { playtimeFor, playtimeQuery } from "@/modules/tracking/playtime";
import { setGameStatus } from "@/modules/tracking/service";
import type { LibraryFilters } from "./filters";
import { refreshPlayHistory } from "./importer";
import { normalizeTitle, sortTitle } from "./normalize";

const lowerAny = (column: unknown, values: string[]) => sql`exists (select 1 from unnest(${column}) v where lower(v) = any(array[${sql.join(values.map((v) => sql`${v.toLowerCase()}`), sql`, `)}]::text[]))`;
const ids = (values: string[]) => sql`array[${sql.join(values.map((v) => sql`${v}`), sql`, `)}]::text[]`;
const latestRating = sql<number | null>`(select r.overall from ${reviews} r where r.game_id = ${games.id} and r.overall is not null order by r.reviewed_at desc limit 1)`;
const lastPlayed = sql<Date | null>`(select max(o.last_played_at) from ${gameOwnership} o where o.game_id = ${games.id})`;

function where(userId: string, f: LibraryFilters, settings: Settings, minutes: SQL): SQL {
  const c: (SQL | undefined)[] = [eq(games.userId, userId), isNull(games.deletedAt)];
  if (f.q) {
    const text = normalizeTitle(f.q);
    c.push(sql`${games.normalizedTitle} like ${`%${text.replace(/[%_\\]/g, "\\$&")}%`}`);
  }
  const own = (extra: SQL) => sql`exists (select 1 from ${gameOwnership} o where o.game_id = ${games.id} and ${extra})`;
  if (f.owned === "owned") c.push(own(sql`o.status = 'owned'`));
  if (f.owned === "removed") c.push(not(own(sql`o.status = 'owned'`)));
  if (f.kind === "game") c.push(eq(games.kind, "game"));
  if (f.kind === "extras") c.push(sql`${games.kind} <> 'game'`);
  if (f.platform.length) c.push(own(sql`o.platform = any(${ids(f.platform)})`));
  if (f.store.length) c.push(own(sql`o.storefront = any(${ids(f.store)})`));
  if (f.genre.length) c.push(lowerAny(games.genres, f.genre));
  if (f.developer.length) c.push(lowerAny(games.developers, f.developer));
  if (f.publisher.length) c.push(lowerAny(games.publishers, f.publisher));
  if (f.tag.length) c.push(sql`exists (select 1 from ${gameTags} t where t.game_id = ${games.id} and t.tag_id::text = any(${ids(f.tag)}))`);
  if (f.collection.length) c.push(sql`exists (select 1 from ${collectionGames} t where t.game_id = ${games.id} and t.collection_id::text = any(${ids(f.collection)}))`);
  if (f.status.length) c.push(inArray(games.status, f.status));
  if (f.played) c.push(eq(games.playHistory, f.played));
  if (f.decade) c.push(sql`${games.releaseYear} between ${Math.floor(f.decade)} and ${Math.floor(f.decade) + 9}`);
  if (f.yearFrom) c.push(sql`${games.releaseYear} >= ${Math.floor(f.yearFrom)}`);
  if (f.yearTo) c.push(sql`${games.releaseYear} <= ${Math.floor(f.yearTo)}`);
  if (f.lengthMin) c.push(sql`${games.typicalLength} >= ${Math.round(f.lengthMin * 60)}`);
  if (f.lengthMax) c.push(sql`${games.typicalLength} <= ${Math.round(f.lengthMax * 60)}`);
  if (f.hoursMin) c.push(sql`${minutes} >= ${Math.round(f.hoursMin * 60)}`);
  if (f.hoursMax) c.push(sql`${minutes} <= ${Math.round(f.hoursMax * 60)}`);
  if (f.ratingMin) c.push(sql`${latestRating} >= ${f.ratingMin}`);
  if (f.single) c.push(eq(games.singlePlayer, true));
  const selected = sql`exists (select 1 from ${monthlyAttempts} a where a.game_id = ${games.id} and a.status <> 'rerolled')`;
  if (f.gotm) c.push(f.gotm === "yes" ? selected : not(selected));
  if (f.eligible) {
    const eligible = and(...coreRules(settings.selection).map((r) => not(sql`coalesce(${r.blocked}, false)`)))!;
    c.push(f.eligible === "yes" ? eligible : not(eligible));
  }
  return and(...c)!;
}

export const PAGE_SIZE = 60;

export async function browse(userId: string, f: LibraryFilters, settings: Settings) {
  const needsTime = f.sort === "playtime" || !!f.hoursMin || !!f.hoursMax;
  const minutes = sql`coalesce(pt.minutes, 0)`;
  const condition = where(userId, f, settings, minutes);
  const order: Record<LibraryFilters["sort"], SQL> = {
    title: sql`${games.sortTitle}`, added: sql`${games.createdAt} desc`, released: sql`${games.releaseDate} desc nulls last, ${games.releaseYear} desc nulls last`,
    playtime: sql`${minutes} desc`, length: sql`${games.typicalLength} asc nulls last`, rating: sql`${latestRating} desc nulls last`, lastPlayed: sql`${lastPlayed} desc nulls last`,
  };
  const join = needsTime ? sql`left join (${playtimeQuery(userId)}) pt on pt.game_id = ${games.id}` : sql``;
  const total = ((await db.execute(sql`select count(*)::int as n from ${games} ${join} where ${condition}`)).rows[0] as { n: number }).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(f.page, pages);
  const { rows } = await db.execute(sql`select ${games.id} as id from ${games} ${join} where ${condition} order by ${order[f.sort]}, ${games.sortTitle}, ${games.id} limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`);
  const order2 = (rows as { id: string }[]).map((r) => r.id);
  return { total, page, pages, items: await cardsFor(userId, order2) };
}

export type GameCardData = {
  id: string; title: string; releaseYear: number | null; status: GameStatus; coverUrl: string | null; accent: string | null; platforms: string[]; stores: string[]; genres: string[];
  ttbMain: number | null; rating: number | null; minutes: number; owned: boolean;
};
export async function cardsFor(userId: string, gameIds: string[]): Promise<GameCardData[]> {
  if (!gameIds.length) return [];
  const [rows, own, time] = await Promise.all([
    db.select({ g: games, rating: latestRating }).from(games).where(and(eq(games.userId, userId), inArray(games.id, gameIds))),
    db.select({ gameId: gameOwnership.gameId, storefront: gameOwnership.storefront, platform: gameOwnership.platform, status: gameOwnership.status }).from(gameOwnership).where(inArray(gameOwnership.gameId, gameIds)),
    playtimeFor(userId, gameIds),
  ]);
  const by = new Map(rows.map((r) => [r.g.id, r]));
  return gameIds.flatMap((id) => {
    const r = by.get(id);
    if (!r) return [];
    const mine = own.filter((o) => o.gameId === id);
    const live = mine.filter((o) => o.status === "owned");
    const shown = live.length ? live : mine;
    return [{
      id, title: r.g.title, releaseYear: r.g.releaseYear, status: r.g.status, coverUrl: r.g.coverUrl, accent: r.g.accent, genres: r.g.genres, ttbMain: r.g.typicalLength,
      platforms: [...new Set(shown.map((o) => o.platform))], stores: [...new Set(shown.map((o) => o.storefront))],
      rating: r.rating === null ? null : Number(r.rating), minutes: time.get(id)?.minutes ?? 0, owned: live.length > 0,
    }];
  });
}

/** The choices offered in filter lists, most common first. */
export async function facets(userId: string) {
  const list = async (column: SQL, limit: number) => ((await db.execute(sql`select v as value, count(*)::int as n from ${games}, unnest(${column}) v where ${games.userId} = ${userId} and ${games.deletedAt} is null and ${games.kind} = 'game' group by v order by n desc, v limit ${limit}`)).rows as { value: string; n: number }[]);
  const own = async (column: SQL) => ((await db.execute(sql`select ${column} as value, count(distinct o.game_id)::int as n from ${gameOwnership} o join ${games} on ${games.id} = o.game_id where o.user_id = ${userId} and o.status = 'owned' and ${games.deletedAt} is null group by 1 order by n desc, 1`)).rows as { value: string; n: number }[]);
  const [found, themes, developers, publishers, franchises, countries, platforms, stores, decades, tagRows, collectionRows, mine] = await Promise.all([
    list(sql`${games.genres}`, 80), list(sql`${games.themes}`, 60), list(sql`${games.developers}`, 200), list(sql`${games.publishers}`, 200), list(sql`${games.franchises}`, 200), list(sql`${games.countries}`, 80),
    own(sql`o.platform`), own(sql`o.storefront`),
    db.execute(sql`select (${games.releaseYear} / 10 * 10)::text as value, count(*)::int as n from ${games} where ${games.userId} = ${userId} and ${games.releaseYear} is not null and ${games.deletedAt} is null group by 1 order by 1 desc`).then((r) => r.rows as { value: string; n: number }[]),
    db.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.userId, userId)).orderBy(asc(tags.name)),
    db.select({ id: collections.id, name: collections.name }).from(collections).where(eq(collections.userId, userId)).orderBy(asc(collections.name)),
    ownGenreNames(userId),
  ]);
  // A genre the user has just made is offered at once, before any game has it.
  const genres = [...found, ...mine.filter((n) => !found.some((g) => g.value.toLowerCase() === n.toLowerCase())).map((value) => ({ value, n: 0 }))];
  return { genres, themes, developers, publishers, franchises, countries, platforms, stores, decades, tags: tagRows, collections: collectionRows };
}
export type Facets = Awaited<ReturnType<typeof facets>>;

export type ManualGame = { title: string; platform: string; storefront?: "manual"; status: GameStatus; metadata: GameMetadata; /** Genres typed by the user, as opposed to looked up. */ ownGenres?: string[] };

export async function addManualGame(userId: string, input: ManualGame) {
  const title = input.title.trim();
  const id = await db.transaction(async (tx) => {
    const normalized = normalizeTitle(title);
    const [clash] = await tx.select({ id: games.id }).from(games).innerJoin(gameOwnership, eq(gameOwnership.gameId, games.id))
      .where(and(eq(games.userId, userId), isNull(games.deletedAt), eq(games.normalizedTitle, normalized), eq(gameOwnership.platform, input.platform)));
    if (clash) throw new UserError(`${title} for ${input.platform} is already in your library.`, "exists");
    const [game] = await tx.insert(games).values({ userId, title, sortTitle: sortTitle(title), normalizedTitle: normalized }).returning({ id: games.id });
    await tx.insert(gameOwnership).values({ userId, gameId: game.id, storefront: "manual", externalId: randomUUID(), title, platform: input.platform });
    await saveMetadata(game.id, "manual", { ...input.metadata, title }, tx);
    await resolveMetadata(game.id, tx);
    await refreshPlayHistory([game.id], tx);
    return game.id;
  });
  if (input.ownGenres?.length) await addGenres(userId, [id], input.ownGenres);
  if (input.status !== "unknown") await setGameStatus(userId, [id], input.status);
  await enqueue("enrich_metadata", { userId }, { uniqueKey: `enrich:${userId}` });
  return id;
}

/** Only copies added by hand can be deleted; a synced copy would simply come back. */
export async function removeManualOwnership(userId: string, ownershipId: string) {
  const [row] = await db.delete(gameOwnership).where(and(eq(gameOwnership.id, ownershipId), eq(gameOwnership.userId, userId), eq(gameOwnership.storefront, "manual"))).returning();
  if (!row) throw new UserError("Only copies you added by hand can be removed.");
  await refreshPlayHistory([row.gameId]);
}
export async function addManualOwnership(userId: string, gameId: string, platform: string) {
  const [g] = await db.select().from(games).where(and(eq(games.id, gameId), eq(games.userId, userId)));
  if (!g) throw new UserError("That game is not in your library.");
  await db.insert(gameOwnership).values({ userId, gameId, storefront: "manual", externalId: randomUUID(), title: g.title, platform });
  await refreshPlayHistory([gameId]);
}

export async function ensureTags(userId: string, names: string[]) {
  const clean = [...new Map(names.map((n) => n.trim().slice(0, 60)).filter(Boolean).map((n) => [n.toLowerCase(), n])).values()];
  if (!clean.length) return [];
  await db.insert(tags).values(clean.map((name) => ({ userId, name }))).onConflictDoNothing();
  return db.select().from(tags).where(and(eq(tags.userId, userId), sql`lower(${tags.name}) = any(${ids(clean.map((c) => c.toLowerCase()))})`));
}
const ownIds = async (userId: string, gameIds: string[]) => (await db.select({ id: games.id }).from(games).where(and(eq(games.userId, userId), inArray(games.id, gameIds)))).map((r) => r.id);

export async function setGameTags(userId: string, gameId: string, names: string[]) {
  const [own] = await ownIds(userId, [gameId]);
  if (!own) throw new UserError("That game is not in your library.");
  const rows = await ensureTags(userId, names);
  await db.transaction(async (tx) => {
    await tx.delete(gameTags).where(eq(gameTags.gameId, own));
    if (rows.length) await tx.insert(gameTags).values(rows.map((t) => ({ gameId: own, tagId: t.id })));
  });
}
export async function addTags(userId: string, gameIds: string[], names: string[]) {
  const rows = await ensureTags(userId, names), own = await ownIds(userId, gameIds);
  const values = own.flatMap((gameId) => rows.map((t) => ({ gameId, tagId: t.id })));
  if (values.length) await db.insert(gameTags).values(values).onConflictDoNothing();
}

export async function saveCollection(userId: string, input: { id?: string; name: string; description: string | null }) {
  const [clash] = await db.select({ id: collections.id }).from(collections).where(and(eq(collections.userId, userId), sql`lower(${collections.name}) = ${input.name.toLowerCase()}`));
  if (clash && clash.id !== input.id) throw new UserError("You already have a collection with that name.");
  if (input.id) {
    await db.update(collections).set({ name: input.name, description: input.description }).where(and(eq(collections.id, input.id), eq(collections.userId, userId)));
    return input.id;
  }
  return (await db.insert(collections).values({ userId, name: input.name, description: input.description }).returning({ id: collections.id }))[0].id;
}
export const deleteCollection = (userId: string, id: string) => db.delete(collections).where(and(eq(collections.id, id), eq(collections.userId, userId)));
export async function setInCollection(userId: string, collectionId: string, gameIds: string[], member: boolean) {
  const [c] = await db.select({ id: collections.id }).from(collections).where(and(eq(collections.id, collectionId), eq(collections.userId, userId)));
  if (!c) throw new UserError("That collection no longer exists.");
  const own = await ownIds(userId, gameIds);
  if (!own.length) return;
  if (member) await db.insert(collectionGames).values(own.map((gameId) => ({ collectionId, gameId }))).onConflictDoNothing();
  else await db.delete(collectionGames).where(and(eq(collectionGames.collectionId, collectionId), inArray(collectionGames.gameId, own)));
}
export const listCollections = async (userId: string) => (await db.execute(sql`
  select c.id, c.name, c.description, count(g.id)::int as count,
    (array_agg(g.id order by cg.added_at desc) filter (where g.cover_url is not null))[1:4] as covers
  from ${collections} c left join ${collectionGames} cg on cg.collection_id = c.id left join ${games} g on g.id = cg.game_id and g.deleted_at is null
  where c.user_id = ${userId} group by c.id order by lower(c.name)`)).rows as { id: string; name: string; description: string | null; count: number; covers: string[] | null }[];

export const listPresets = (userId: string, scope: "library" | "selection") => db.select().from(filterPresets).where(and(eq(filterPresets.userId, userId), eq(filterPresets.scope, scope))).orderBy(asc(filterPresets.name));
export async function savePreset(userId: string, scope: "library" | "selection", name: string, filters: Record<string, unknown>) {
  await db.delete(filterPresets).where(and(eq(filterPresets.userId, userId), eq(filterPresets.scope, scope), sql`lower(${filterPresets.name}) = ${name.toLowerCase()}`));
  await db.insert(filterPresets).values({ userId, scope, name, filters });
}
export const deletePreset = (userId: string, id: string) => db.delete(filterPresets).where(and(eq(filterPresets.id, id), eq(filterPresets.userId, userId)));

export async function setExcluded(userId: string, gameIds: string[], excluded: boolean) {
  await db.update(games).set({ challengeExcluded: excluded }).where(and(eq(games.userId, userId), inArray(games.id, gameIds)));
}

export const reviewQueueWhere = (userId: string) => and(eq(games.userId, userId), isNull(games.deletedAt), eq(games.kind, "game"), eq(games.playHistory, "unknown"),
  sql`exists (select 1 from ${gameOwnership} o where o.game_id = ${games.id} and o.status = 'owned')`)!;
export const reviewQueueCount = (userId: string) => db.$count(games, reviewQueueWhere(userId));

/** Quick lookup for pickers. */
export async function searchGames(userId: string, query: string, limit = 12) {
  const text = normalizeTitle(query).replace(/[%_\\]/g, "\\$&");
  return db.select({ id: games.id, title: games.title, releaseYear: games.releaseYear, coverUrl: games.coverUrl }).from(games)
    .where(and(eq(games.userId, userId), isNull(games.deletedAt), text ? sql`${games.normalizedTitle} like ${`%${text}%`}` : or(inArray(games.status, ["playing", "replaying"]))))
    .orderBy(sql`(${games.normalizedTitle} like ${`${text}%`}) desc`, sql`(${games.status} in ('playing','replaying','paused')) desc`, asc(games.sortTitle)).limit(limit);
}

export const reviewQueue = async (userId: string, limit = 60, offset = 0) => cardsFor(userId, (await db.select({ id: games.id }).from(games).where(reviewQueueWhere(userId)).orderBy(asc(games.sortTitle), asc(games.id)).limit(limit).offset(offset)).map((r) => r.id));
