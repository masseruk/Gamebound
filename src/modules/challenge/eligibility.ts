import { and, eq, isNull, not, or, sql, type SQL } from "drizzle-orm";
import { db, type Q } from "@/db";
import { collectionGames, completions, gameOwnership, games, gameTags, gamingSessions, monthlyAttempts, playthroughs } from "@/db/schema";
import type { Settings } from "@/modules/settings/schema";
import type { SelectionFilters } from "./types";

type Rule = { code: string; message: string; blocked: SQL };

/**
 * The core rules, each written once. The shortlist requires that none apply, and the game page
 * lists the ones that do, so the explanation can never disagree with the draw.
 */
export function coreRules(options: { includeUnknownHistory: boolean }): Rule[] {
  const rules: Rule[] = [
    { code: "not_owned", message: "It is no longer in any of your libraries.", blocked: sql`not exists (select 1 from ${gameOwnership} o where o.game_id = ${games.id} and o.status = 'owned')` },
    { code: "not_a_game", message: "It is DLC, a demo, a soundtrack or software rather than a full game.", blocked: sql`${games.kind} <> 'game'` },
    { code: "multiplayer_only", message: "It can only be played with other people.", blocked: sql`(${games.multiplayer} is true and ${games.singlePlayer} is false)` },
    { code: "excluded", message: "You excluded it from monthly selection.", blocked: sql`${games.challengeExcluded}` },
    { code: "selected_before", message: "It has already been a Game of the Month.", blocked: sql`exists (select 1 from ${monthlyAttempts} a where a.game_id = ${games.id} and a.status <> 'rerolled')` },
    { code: "completed", message: "You have already completed it.", blocked: sql`(${games.status} in ('completed','fully_completed') or exists (select 1 from ${completions} c where c.game_id = ${games.id}))` },
    { code: "abandoned", message: "You have already tried it and abandoned it.", blocked: sql`${games.status} = 'abandoned'` },
    { code: "in_progress", message: "You are already playing it.", blocked: sql`(${games.status} in ('playing','paused','replaying') or exists (select 1 from ${playthroughs} p where p.game_id = ${games.id} and p.status in ('playing','paused')))` },
    { code: "played", message: "You have played it before.", blocked: sql`(${games.playHistory} = 'played' or exists (select 1 from ${gamingSessions} s where s.game_id = ${games.id}))` },
  ];
  if (!options.includeUnknownHistory) {
    rules.push({ code: "unknown_history", message: "It is not known whether you have played it. Confirm that in the review queue.", blocked: sql`${games.playHistory} = 'unknown'` });
  }
  return rules;
}

const textArray = (values: string[]) => sql`array[${sql.join(values.map((v) => sql`${v}`), sql`, `)}]::text[]`;
/** Case-insensitive overlap, because providers disagree about capitals. */
const overlaps = (column: SQL | typeof games.genres, values: string[]) =>
  sql`exists (select 1 from unnest(${column}) v where lower(v) = any(${textArray(values.map((v) => v.toLowerCase()))}))`;
const uuids = (values: string[]) => sql`array[${sql.join(values.map((v) => sql`${v}`), sql`, `)}]::uuid[]`;

export type FilterContext = { birthYear: number | null };

/** Named so the "nothing matches" screen can say which filter to relax. */
export function filterConditions(f: SelectionFilters, ctx: FilterContext): { key: string; label: string; where: SQL }[] {
  const out: { key: string; label: string; where: SQL }[] = [];
  const add = (key: string, label: string, where: SQL | undefined) => where && out.push({ key, label, where });
  const owned = (condition: SQL) => sql`exists (select 1 from ${gameOwnership} o where o.game_id = ${games.id} and o.status = 'owned' and ${condition})`;
  if (f.platforms.length) add("platforms", "Platform", owned(sql`o.platform = any(${textArray(f.platforms)})`));
  if (f.storefronts.length) add("storefronts", "Storefront", owned(sql`o.storefront = any(${textArray(f.storefronts)})`));
  if (f.genres.length) add("genres", "Genre", overlaps(games.genres, f.genres));
  if (f.excludedGenres.length) add("excludedGenres", "Excluded genres", not(overlaps(games.genres, f.excludedGenres)));
  if (f.themes.length) add("themes", "Theme", overlaps(sql`${games.themes} || ${games.genres}`, f.themes));
  if (f.developers.length) add("developers", "Developer", overlaps(sql`${games.developers}`, f.developers));
  if (f.franchises.length) add("franchises", "Franchise", overlaps(sql`${games.franchises}`, f.franchises));
  if (f.countries.length) add("countries", "Country", overlaps(sql`${games.countries}`, f.countries));
  if (f.yearFrom != null || f.yearTo != null) add("years", "Release years", and(
    f.yearFrom != null ? sql`${games.releaseYear} >= ${f.yearFrom}` : undefined, f.yearTo != null ? sql`${games.releaseYear} <= ${f.yearTo}` : undefined));
  if (f.birthYear) add("birthYear", "Released the year you were born", ctx.birthYear ? eq(games.releaseYear, ctx.birthYear) : sql`false`);
  if (f.lengthMin != null || f.lengthMax != null) {
    const inRange = and(
      f.lengthMin != null ? sql`${games.typicalLength} >= ${f.lengthMin}` : undefined, f.lengthMax != null ? sql`${games.typicalLength} <= ${f.lengthMax}` : undefined)!;
    add("length", "Length", f.includeUnknownLength ? or(isNull(games.typicalLength), inRange) : and(sql`${games.typicalLength} is not null`, inRange));
  }
  if (f.mode === "single_only") add("mode", "Game mode", sql`(${games.singlePlayer} is true and ${games.multiplayer} is not true)`);
  if (f.mode === "with_multiplayer") add("mode", "Game mode", sql`${games.multiplayer} is true`);
  if (f.collections.length) add("collections", "Collections", sql`exists (select 1 from ${collectionGames} c where c.game_id = ${games.id} and c.collection_id = any(${uuids(f.collections)}))`);
  if (f.excludedCollections.length) add("excludedCollections", "Excluded collections", sql`not exists (select 1 from ${collectionGames} c where c.game_id = ${games.id} and c.collection_id = any(${uuids(f.excludedCollections)}))`);
  if (f.tags.length) add("tags", "Tags", sql`exists (select 1 from ${gameTags} t where t.game_id = ${games.id} and t.tag_id = any(${uuids(f.tags)}))`);
  return out;
}

export type PoolQuery = { userId: string; settings: Settings; filters: (SelectionFilters | null | undefined)[] };

export function eligibleWhere({ userId, settings, filters }: PoolQuery): SQL {
  const ctx = { birthYear: settings.selection.birthYear };
  return and(
    eq(games.userId, userId), isNull(games.deletedAt),
    ...coreRules(settings.selection).map((r) => not(r.blocked)),
    ...filters.flatMap((f) => (f ? filterConditions(f, ctx).map((c) => c.where) : [])),
  )!;
}

export async function eligibleIds(query: PoolQuery, q: Q = db): Promise<string[]> {
  return (await q.select({ id: games.id }).from(games).where(eligibleWhere(query))).map((r) => r.id);
}
export async function eligibleCount(query: PoolQuery, q: Q = db): Promise<number> {
  return q.$count(games, eligibleWhere(query));
}

export async function explainEligibility(userId: string, gameId: string, settings: Settings) {
  const rules = coreRules(settings.selection);
  const columns = Object.fromEntries(rules.map((r) => [r.code, sql<boolean>`coalesce(${r.blocked}, false)`]));
  const [row] = await db.select(columns).from(games).where(and(eq(games.id, gameId), eq(games.userId, userId)));
  const reasons = row ? rules.filter((r) => row[r.code]).map(({ code, message }) => ({ code, message })) : [];
  return { eligible: !!row && reasons.length === 0, reasons };
}

/** With nothing matching, which single filter would help most if it were dropped? Core rules are never offered. */
export async function suggestRelaxations(userId: string, settings: Settings, filters: SelectionFilters, theme: SelectionFilters | null) {
  const ctx = { birthYear: settings.selection.birthYear };
  const base = and(eq(games.userId, userId), isNull(games.deletedAt), ...coreRules(settings.selection).map((r) => not(r.blocked)));
  const own = filterConditions(filters, ctx);
  const fromTheme = theme ? filterConditions(theme, ctx) : [];
  const options = await Promise.all([
    ...own.map(async (c) => ({ key: c.key, label: c.label, count: await db.$count(games, and(base, ...own.filter((x) => x !== c).map((x) => x.where), ...fromTheme.map((x) => x.where))) })),
    ...(theme ? [db.$count(games, and(base, ...own.map((x) => x.where))).then((count) => ({ key: "theme", label: "The monthly theme", count }))] : []),
  ]);
  return options.filter((o) => o.count > 0).sort((a, b) => b.count - a.count);
}
