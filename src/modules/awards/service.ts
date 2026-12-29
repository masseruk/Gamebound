import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db, type Q } from "@/db";
import { awardCategories, awardNominations, completions, games, gamingSessions, journalEntries, monthlyAttempts, playtimeSnapshots, reviews, screenshots } from "@/db/schema";
import { UserError } from "@/lib/errors";

const DEFAULTS: [string, "game" | "moment" | "screenshot"][] = [
  ["Game of the Year", "game"], ["Best Game of the Month", "game"], ["Best Gameplay", "game"], ["Best Story", "game"], ["Best Soundtrack", "game"], ["Best Art Direction", "game"], ["Best Atmosphere", "game"],
  ["Biggest Surprise", "game"], ["Biggest Disappointment", "game"], ["Best Retro Game", "game"], ["Best Indie Game", "game"], ["Most Memorable Moment", "moment"], ["Best Screenshot", "screenshot"],
];
export const seedAwardCategories = (userId: string, q: Q) => q.insert(awardCategories).values(DEFAULTS.map(([name, kind], sort) => ({ userId, name, kind, sort }))).onConflictDoNothing();

export async function awardsForYear(userId: string, year: number) {
  const [categories, nominations] = await Promise.all([
    db.select().from(awardCategories).where(eq(awardCategories.userId, userId)).orderBy(asc(awardCategories.sort), asc(awardCategories.name)),
    db.select({ n: awardNominations, gameTitle: games.title, coverUrl: games.coverUrl, accent: games.accent, entryTitle: journalEntries.title }).from(awardNominations).leftJoin(games, eq(games.id, awardNominations.gameId)).leftJoin(journalEntries, eq(journalEntries.id, awardNominations.entryId))
      .where(and(eq(awardNominations.userId, userId), eq(awardNominations.year, year))).orderBy(sql`case ${awardNominations.result} when 'winner' then 0 when 'runner_up' then 1 else 2 end`, asc(awardNominations.createdAt)),
  ]);
  return categories.map((c) => ({ ...c, nominations: nominations.filter((n) => n.n.categoryId === c.id) })).filter((c) => !c.archived || c.nominations.length);
}
export type AwardCategoryView = Awaited<ReturnType<typeof awardsForYear>>[number];
export const awardYears = async (userId: string) => (await db.selectDistinct({ year: awardNominations.year }).from(awardNominations).where(eq(awardNominations.userId, userId))).map((r) => r.year);

/** Ideas drawn from what was played and rated that year, best rated first. Choosing is always left to the user. */
export async function suggestNominees(userId: string, year: number, tz: string, limit = 24) {
  const inYear = (c: ReturnType<typeof sql>) => sql`extract(year from ${c} at time zone ${tz}) = ${year}`;
  return (await db.execute(sql`
    select g.id, g.title, (select r.overall from ${reviews} r where r.game_id = g.id and r.overall is not null order by r.reviewed_at desc limit 1)::float as rating
    from ${games} g where g.user_id = ${userId} and g.deleted_at is null and (
      exists (select 1 from ${completions} x where x.game_id = g.id and ${inYear(sql`x.completed_at`)}) or exists (select 1 from ${reviews} x where x.game_id = g.id and ${inYear(sql`x.reviewed_at`)})
      or exists (select 1 from ${gamingSessions} x where x.game_id = g.id and ${inYear(sql`x.started_at`)}) or exists (select 1 from ${playtimeSnapshots} x where x.game_id = g.id and x.delta > 0 and ${inYear(sql`x.captured_at`)})
      or exists (select 1 from ${monthlyAttempts} x where x.game_id = g.id and x.status <> 'rerolled' and ${inYear(sql`x.selected_at`)}))
    order by rating desc nulls last, g.sort_title limit ${limit}`)).rows as { id: string; title: string; rating: number | null }[];
}

export async function saveCategory(userId: string, input: { id?: string; name: string; kind: "game" | "moment" | "screenshot"; archived: boolean }) {
  const [clash] = await db.select({ id: awardCategories.id }).from(awardCategories).where(and(eq(awardCategories.userId, userId), sql`lower(${awardCategories.name}) = ${input.name.toLowerCase()}`));
  if (clash && clash.id !== input.id) throw new UserError("You already have a category with that name.");
  if (input.id) await db.update(awardCategories).set({ name: input.name, archived: input.archived }).where(and(eq(awardCategories.id, input.id), eq(awardCategories.userId, userId)));
  else await db.insert(awardCategories).values({ userId, name: input.name, kind: input.kind, sort: 100 });
}

export async function saveNomination(userId: string, input: { id?: string; categoryId: string; year: number; gameId: string | null; screenshotId: string | null; entryId: string | null; result: "nominee" | "runner_up" | "winner"; note: string | null }) {
  if (!input.gameId && !input.screenshotId && !input.note?.trim()) throw new UserError("Choose a game or a screenshot, or describe the moment.");
  const checks = await Promise.all([
    db.$count(awardCategories, and(eq(awardCategories.id, input.categoryId), eq(awardCategories.userId, userId))),
    input.gameId ? db.$count(games, and(eq(games.id, input.gameId), eq(games.userId, userId))) : 1, input.screenshotId ? db.$count(screenshots, and(eq(screenshots.id, input.screenshotId), eq(screenshots.userId, userId))) : 1,
    input.entryId ? db.$count(journalEntries, and(eq(journalEntries.id, input.entryId), eq(journalEntries.userId, userId))) : 1,
  ]);
  if (checks.some((c) => !c)) throw new UserError("Part of that nomination no longer exists.");
  await db.transaction(async (tx) => {
    // The old winner steps down to runner-up rather than disappearing.
    if (input.result === "winner") await tx.update(awardNominations).set({ result: "runner_up" }).where(and(eq(awardNominations.userId, userId), eq(awardNominations.categoryId, input.categoryId), eq(awardNominations.year, input.year), eq(awardNominations.result, "winner"), input.id ? ne(awardNominations.id, input.id) : undefined));
    const { id, ...values } = input;
    if (id) await tx.update(awardNominations).set(values).where(and(eq(awardNominations.id, id), eq(awardNominations.userId, userId)));
    else await tx.insert(awardNominations).values({ userId, ...values });
  });
}
export const deleteNomination = (userId: string, id: string) => db.delete(awardNominations).where(and(eq(awardNominations.id, id), eq(awardNominations.userId, userId)));
