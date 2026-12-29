import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { games, journalDrafts, journalEntries, journalEntryTags, journalScreenshots, monthlyAttempts, monthlyChallenges, playthroughs, screenshots, tags, type JournalEntry } from "@/db/schema";
import { now } from "@/lib/clock";
import { UserError } from "@/lib/errors";
import { monthKey } from "@/lib/time";
import { ensureTags } from "@/modules/library/service";
import { countWords, docRefs, docText, isEmptyDoc, sanitizeDoc, type RichDoc } from "./doc";

export type EntryInput = {
  id?: string; draftId?: string | null; title: string | null; gameId: string | null; playthroughId?: string | null; challengeId?: string | null; content: unknown; entryAt: Date;
  playtimeMinutes: number | null; sessionMinutes: number | null; progress: string | null; tags: string[]; expectedUpdatedAt?: string | null;
};

/** Finds the challenge the entry belongs to: the month being written about, if this game was that month's. */
async function challengeFor(userId: string, gameId: string, entryAt: Date, tz: string) {
  const [row] = await db.select({ id: monthlyChallenges.id }).from(monthlyAttempts).innerJoin(monthlyChallenges, eq(monthlyChallenges.id, monthlyAttempts.challengeId))
    .where(and(eq(monthlyAttempts.userId, userId), eq(monthlyAttempts.gameId, gameId), eq(monthlyChallenges.month, monthKey(entryAt, tz)))).limit(1);
  return row?.id ?? null;
}

/**
 * Writing never touches progress, playthroughs or monthly results. An entry about an earlier time is only
 * marked as retrospective, with the date reflected on and the date of writing kept separately.
 */
export async function saveEntry(userId: string, input: EntryInput, tz: string): Promise<JournalEntry> {
  const content = sanitizeDoc(input.content);
  if (isEmptyDoc(content) && !input.title?.trim()) throw new UserError("Write something, or add a screenshot, before saving.");
  if (input.entryAt.getTime() > now().getTime() + 86_400_000) throw new UserError("The entry date is in the future.");
  if (input.gameId && !(await db.$count(games, and(eq(games.id, input.gameId), eq(games.userId, userId))))) throw new UserError("That game is not in your library.");
  const text = docText(content);
  const refs = docRefs(content);
  const owned = refs.screenshots.length ? await db.select({ id: screenshots.id }).from(screenshots).where(and(eq(screenshots.userId, userId), inArray(screenshots.id, refs.screenshots))) : [];
  const [pt] = input.gameId ? (input.playthroughId
    ? await db.select().from(playthroughs).where(and(eq(playthroughs.id, input.playthroughId), eq(playthroughs.gameId, input.gameId)))
    : await db.select().from(playthroughs).where(and(eq(playthroughs.gameId, input.gameId), sql`${playthroughs.startedAt} <= ${input.entryAt.toISOString()}::timestamptz + interval '1 day'`)).orderBy(desc(playthroughs.number)).limit(1)) : [];
  let challengeId: string | null = null;
  if (input.challengeId) {
    const [c] = await db.select({ id: monthlyChallenges.id }).from(monthlyChallenges).where(and(eq(monthlyChallenges.id, input.challengeId), eq(monthlyChallenges.userId, userId)));
    challengeId = c?.id ?? null;
  } else if (input.challengeId === undefined && input.gameId) challengeId = await challengeFor(userId, input.gameId, input.entryAt, tz);
  const tagRows = await ensureTags(userId, input.tags);

  return db.transaction(async (tx) => {
    const values = {
      title: input.title?.trim().slice(0, 300) || null, gameId: input.gameId, playthroughId: pt?.id ?? null, challengeId, content, contentText: text, wordCount: countWords(text), entryAt: input.entryAt,
      playtimeMinutes: input.playtimeMinutes, sessionMinutes: input.sessionMinutes, progress: input.progress?.trim().slice(0, 300) || null,
    };
    let entry: JournalEntry;
    if (input.id) {
      const [before] = await tx.select().from(journalEntries).where(and(eq(journalEntries.id, input.id), eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt))).for("update");
      if (!before) throw new UserError("That entry no longer exists.");
      if (input.expectedUpdatedAt && before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new UserError("This entry was changed on another device since you opened it. Your version is safe in your drafts.", "conflict");
      }
      [entry] = await tx.update(journalEntries).set({ ...values, retrospective: isRetrospective(before.createdAt, input.entryAt), updatedAt: new Date() }).where(eq(journalEntries.id, before.id)).returning();
    } else {
      const at = now();
      [entry] = await tx.insert(journalEntries).values({ userId, ...values, retrospective: isRetrospective(at, input.entryAt), createdAt: at, updatedAt: at }).returning();
    }
    await tx.delete(journalScreenshots).where(eq(journalScreenshots.entryId, entry.id));
    if (owned.length) {
      await tx.insert(journalScreenshots).values(owned.map((s) => ({ entryId: entry.id, screenshotId: s.id, position: refs.screenshots.indexOf(s.id) })));
      // Using a picture is the clearest way of keeping it.
      await tx.update(screenshots).set({ status: "library" }).where(inArray(screenshots.id, owned.map((s) => s.id)));
      if (entry.gameId) await tx.update(screenshots).set({ gameId: entry.gameId }).where(and(inArray(screenshots.id, owned.map((s) => s.id)), isNull(screenshots.gameId)));
    }
    await tx.delete(journalEntryTags).where(eq(journalEntryTags.entryId, entry.id));
    if (tagRows.length) await tx.insert(journalEntryTags).values(tagRows.map((t) => ({ entryId: entry.id, tagId: t.id })));
    await tx.delete(journalDrafts).where(and(eq(journalDrafts.userId, userId), or(eq(journalDrafts.entryId, entry.id), input.draftId ? eq(journalDrafts.id, input.draftId) : undefined)));
    return entry;
  });
}
/** Written more than a week after the time it describes. */
export const isRetrospective = (written: Date, about: Date) => written.getTime() - about.getTime() > 7 * 86_400_000;

export async function deleteEntry(userId: string, id: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(journalEntries).set({ deletedAt: now() }).where(and(eq(journalEntries.id, id), eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt))).returning({ id: journalEntries.id });
    if (row) await tx.delete(journalDrafts).where(eq(journalDrafts.entryId, row.id));
  });
}
/** Deleted entries stay recoverable for 30 days. */
export const listDeleted = (userId: string) => db.select().from(journalEntries).where(and(eq(journalEntries.userId, userId), sql`${journalEntries.deletedAt} is not null`)).orderBy(desc(journalEntries.deletedAt));
export const restoreEntry = (userId: string, id: string) => db.update(journalEntries).set({ deletedAt: null }).where(and(eq(journalEntries.id, id), eq(journalEntries.userId, userId)));
export const purgeDeleted = () => db.delete(journalEntries).where(lt(journalEntries.deletedAt, new Date(now().getTime() - 30 * 86_400_000)));

/* ───────── Drafts ───────── */

export type DraftPayload = { title: string; gameId: string | null; gameTitle?: string | null; content: RichDoc; entryAt: string; playtimeMinutes: number | null; sessionMinutes: number | null; progress: string; tags: string[]; playthroughId?: string | null; challengeId?: string | null };
export async function saveDraft(userId: string, input: { draftId: string; entryId: string | null; payload: DraftPayload }) {
  const payload = { ...input.payload, content: sanitizeDoc(input.payload.content) };
  if (input.entryId) {
    const [e] = await db.select({ id: journalEntries.id }).from(journalEntries).where(and(eq(journalEntries.id, input.entryId), eq(journalEntries.userId, userId)));
    if (!e) throw new UserError("That entry no longer exists.");
    await db.delete(journalDrafts).where(and(eq(journalDrafts.entryId, input.entryId), sql`${journalDrafts.id} <> ${input.draftId}`));
  }
  const [row] = await db.insert(journalDrafts).values({ id: input.draftId, userId, entryId: input.entryId, payload })
    .onConflictDoUpdate({ target: journalDrafts.id, set: { payload, updatedAt: new Date() }, setWhere: eq(journalDrafts.userId, userId) }).returning({ updatedAt: journalDrafts.updatedAt });
  if (!row) throw new UserError("That draft could not be saved.");
  return row.updatedAt.toISOString();
}
export const listDrafts = (userId: string) => db.select().from(journalDrafts).where(eq(journalDrafts.userId, userId)).orderBy(desc(journalDrafts.updatedAt));
export const getDraft = async (userId: string, where: { id?: string; entryId?: string }) => (await db.select().from(journalDrafts).where(and(eq(journalDrafts.userId, userId), where.id ? eq(journalDrafts.id, where.id) : eq(journalDrafts.entryId, where.entryId!))))[0] ?? null;
export const deleteDraft = (userId: string, id: string) => db.delete(journalDrafts).where(and(eq(journalDrafts.id, id), eq(journalDrafts.userId, userId)));

/* ───────── Reading ───────── */

export type JournalQuery = { gameId?: string; range?: { start: Date; end: Date } | null; q?: string; tag?: string; withScreenshots?: boolean; scope?: "monthly" | "ordinary"; challengeId?: string; limit?: number; offset?: number; ascending?: boolean };
export function entryWhere(userId: string, f: JournalQuery): SQL {
  return and(
    eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt), f.gameId ? eq(journalEntries.gameId, f.gameId) : undefined, f.challengeId ? eq(journalEntries.challengeId, f.challengeId) : undefined,
    f.range ? and(gte(journalEntries.entryAt, f.range.start), lt(journalEntries.entryAt, f.range.end)) : undefined,
    f.q?.trim() ? sql`(${journalEntries.search} @@ websearch_to_tsquery('english', ${f.q}) or exists (select 1 from ${games} g where g.id = ${journalEntries.gameId} and g.title ilike ${`%${f.q.trim().replace(/[%_\\]/g, "\\$&")}%`}))` : undefined,
    f.tag ? sql`exists (select 1 from ${journalEntryTags} t where t.entry_id = ${journalEntries.id} and t.tag_id::text = ${f.tag})` : undefined,
    f.withScreenshots ? sql`exists (select 1 from ${journalScreenshots} s where s.entry_id = ${journalEntries.id})` : undefined,
    f.scope === "monthly" ? sql`${journalEntries.challengeId} is not null` : f.scope === "ordinary" ? isNull(journalEntries.challengeId) : undefined,
  )!;
}
const firstShot = sql<string | null>`(select s.screenshot_id from ${journalScreenshots} s where s.entry_id = ${journalEntries.id} order by s.position limit 1)`;
export async function listEntries(userId: string, f: JournalQuery = {}) {
  const order = f.ascending ? [asc(journalEntries.entryAt), asc(journalEntries.id)] : [desc(journalEntries.entryAt), desc(journalEntries.id)];
  return db.select({ entry: journalEntries, gameTitle: games.title, coverUrl: games.coverUrl, accent: games.accent, firstShot }).from(journalEntries).leftJoin(games, eq(games.id, journalEntries.gameId))
    .where(entryWhere(userId, f)).orderBy(...order).limit(f.limit ?? 20).offset(f.offset ?? 0);
}
export type EntryListItem = Awaited<ReturnType<typeof listEntries>>[number];
export const countEntries = (userId: string, f: JournalQuery = {}) => db.$count(journalEntries, entryWhere(userId, f));

export async function getEntry(userId: string, id: string) {
  const [row] = await db.select({ entry: journalEntries, game: games, challenge: monthlyChallenges }).from(journalEntries).leftJoin(games, eq(games.id, journalEntries.gameId)).leftJoin(monthlyChallenges, eq(monthlyChallenges.id, journalEntries.challengeId))
    .where(and(eq(journalEntries.id, id), eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt)));
  if (!row) return null;
  const near = (before: boolean) => db.select({ id: journalEntries.id, title: journalEntries.title, entryAt: journalEntries.entryAt }).from(journalEntries).where(and(
    eq(journalEntries.userId, userId), isNull(journalEntries.deletedAt),
    before ? or(lt(journalEntries.entryAt, row.entry.entryAt), and(eq(journalEntries.entryAt, row.entry.entryAt), lt(journalEntries.id, id))) : or(gt(journalEntries.entryAt, row.entry.entryAt), and(eq(journalEntries.entryAt, row.entry.entryAt), gt(journalEntries.id, id))),
  )).orderBy(...(before ? [desc(journalEntries.entryAt), desc(journalEntries.id)] : [asc(journalEntries.entryAt), asc(journalEntries.id)])).limit(1);
  const [tagRows, [previous], [next]] = await Promise.all([
    db.select({ id: tags.id, name: tags.name }).from(journalEntryTags).innerJoin(tags, eq(tags.id, journalEntryTags.tagId)).where(eq(journalEntryTags.entryId, id)).orderBy(asc(tags.name)), near(true), near(false)]);
  return { ...row, tags: tagRows, previous: previous ?? null, next: next ?? null };
}
/** Years and months that have entries, for the archive. */
export const archive = async (userId: string, tz: string) => (await db.execute(sql`select to_char(date_trunc('month', entry_at at time zone ${tz}), 'YYYY-MM-01') as month, count(*)::int as n from ${journalEntries} where user_id = ${userId} and deleted_at is null group by 1 order by 1 desc`)).rows as { month: string; n: number }[];
export const journalTags = (userId: string) => db.selectDistinct({ id: tags.id, name: tags.name }).from(tags).innerJoin(journalEntryTags, eq(journalEntryTags.tagId, tags.id)).where(eq(tags.userId, userId)).orderBy(asc(tags.name));
export const lastEntryFor = async (gameId: string) => (await db.select({ entryAt: journalEntries.entryAt, createdAt: journalEntries.createdAt }).from(journalEntries).where(and(eq(journalEntries.gameId, gameId), isNull(journalEntries.deletedAt))).orderBy(desc(journalEntries.entryAt)).limit(1))[0] ?? null;
