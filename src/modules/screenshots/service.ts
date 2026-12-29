import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { and, count, desc, eq, gte, inArray, isNull, lt, lte, max, min, or, sql, type SQL } from "drizzle-orm";
import { DateTime } from "luxon";
import { db } from "@/db";
import { gameOwnership, games, gamingSessions, journalEntries, journalScreenshots, playthroughs, screenshots, type Screenshot } from "@/db/schema";
import { now } from "@/lib/clock";
import { sha256 } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { normalizeTitle } from "@/modules/library/normalize";
import { exists, inspectImage, originalPath, resized, writeAtomic } from "./storage";

export type Incoming = {
  data: Buffer; filename: string; source: Screenshot["source"]; tz: string;
  /** The file's own timestamp, used when neither its name nor its EXIF data says when it was taken. */
  modifiedAt?: Date | null; sourcePath?: string | null; appId?: string | null; gameId?: string | null; deviceId?: string | null; caption?: string | null;
};

/** Steam (20240131203015_1.jpg), Windows and console names such as "Game 2024-01-31 20-30-15.png". */
export function dateFromName(name: string, tz: string): Date | null {
  const m = /(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_ T.]*([01]\d|2[0-3])[-_.:h]?([0-5]\d)(?:[-_.:m]?([0-5]\d))?)?/.exec(name);
  if (!m) return null;
  const d = DateTime.fromObject({ year: +m[1], month: +m[2], day: +m[3], hour: +(m[4] ?? 12), minute: +(m[5] ?? 0), second: +(m[6] ?? 0) }, { zone: tz });
  return d.isValid && d.toMillis() <= now().getTime() + 86_400_000 ? d.toJSDate() : null;
}
export function dateFromExif(exif: Buffer | undefined, tz: string): Date | null {
  const m = exif && /((?:19|20)\d{2}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(exif.toString("latin1"));
  if (!m) return null;
  const d = DateTime.fromObject({ year: +m[1], month: +m[2], day: +m[3], hour: +m[4], minute: +m[5], second: +m[6] }, { zone: tz });
  return d.isValid ? d.toJSDate() : null;
}
export const appIdFromPath = (p: string) => /[\\/]760[\\/]remote[\\/](\d+)[\\/]screenshots(?:[\\/]|$)/i.exec(p)?.[1] ?? null;

type Match = { gameId: string; reason: string } | null;

/** Best evidence first. The reason is shown to the user, who can always correct it. */
export async function suggestGame(userId: string, input: { appId?: string | null; sourcePath?: string | null; filename: string; capturedAt: Date }): Promise<Match> {
  const appId = input.appId ?? (input.sourcePath ? appIdFromPath(input.sourcePath) : null);
  if (appId) {
    const [own] = await db.select({ gameId: gameOwnership.gameId }).from(gameOwnership).where(and(eq(gameOwnership.userId, userId), eq(gameOwnership.storefront, "steam"), eq(gameOwnership.externalId, appId)));
    if (own) return { gameId: own.gameId, reason: "Steam app ID" };
  }
  const folders = (input.sourcePath ?? "").split(/[\\/]/).slice(0, -1).reverse().slice(0, 3).map(normalizeTitle).filter((x) => x.length > 2);
  const stem = normalizeTitle(input.filename.replace(/\.[a-z0-9]+$/i, "").replace(/[-_ ]*(20\d{2}[-_.]?\d{2}[-_.]?\d{2}).*$/, ""));
  const wanted = [...folders.map((value) => ({ value, reason: "Folder name" })), ...(stem.length > 2 ? [{ value: stem, reason: "File name" }] : [])];
  for (const { value, reason } of wanted) {
    const hits = await db.select({ id: games.id }).from(games).where(and(eq(games.userId, userId), isNull(games.deletedAt), eq(games.normalizedTitle, value))).limit(2);
    if (hits.length === 1) return { gameId: hits[0].id, reason };
  }
  const during = await db.selectDistinct({ gameId: gamingSessions.gameId }).from(gamingSessions).where(and(eq(gamingSessions.userId, userId), lte(gamingSessions.startedAt, input.capturedAt), or(isNull(gamingSessions.endedAt), gte(gamingSessions.endedAt, input.capturedAt)))).limit(2);
  if (during.length === 1) return { gameId: during[0].gameId, reason: "Taken during a session you recorded" };
  const playing = await db.select({ gameId: playthroughs.gameId }).from(playthroughs).where(and(
    eq(playthroughs.userId, userId), lte(playthroughs.startedAt, input.capturedAt), or(isNull(playthroughs.endedAt), gte(playthroughs.endedAt, input.capturedAt)))).limit(2);
  return playing.length === 1 ? { gameId: playing[0].gameId, reason: "The only game you were playing then" } : null;
}

export async function ingest(userId: string, input: Incoming): Promise<{ screenshot: Screenshot; duplicate: boolean }> {
  const info = await inspectImage(input.data);
  const hash = sha256(input.data);
  const [known] = await db.select().from(screenshots).where(and(eq(screenshots.userId, userId), eq(screenshots.hash, hash)));
  const file = originalPath(hash, info.extension);
  if (known) {
    if (!(await exists(originalPath(known.hash, known.extension)))) await writeAtomic(originalPath(known.hash, known.extension), input.data);
    // Adding a picture by hand is a clear wish to have it, even if it was waiting or dismissed.
    if (input.source !== "upload" || known.status === "library") return { screenshot: known, duplicate: true };
    const [kept] = await db.update(screenshots).set({ status: "library", gameId: known.gameId ?? input.gameId ?? null }).where(eq(screenshots.id, known.id)).returning();
    return { screenshot: kept, duplicate: true };
  }
  const filename = path.basename(input.filename.replace(/\\/g, "/")).replace(/[\u0000-\u001f]/g, "").slice(0, 255) || `screenshot.${info.extension}`;
  const certain = dateFromExif(info.exif, input.tz) ?? dateFromName(filename, input.tz) ?? input.modifiedAt ?? null;
  const capturedAt = certain ?? now();
  const match = input.gameId ? { gameId: input.gameId, reason: null } : await suggestGame(userId, { appId: input.appId, sourcePath: input.sourcePath, filename, capturedAt });
  await writeAtomic(file, input.data);
  const [row] = await db.insert(screenshots).values({
    userId, hash, extension: info.extension, mime: info.mime, originalFilename: filename, width: info.width, height: info.height, bytes: input.data.length, capturedAt, capturedEstimated: !certain,
    source: input.source, sourcePath: input.sourcePath?.slice(0, 1000) ?? null, deviceId: input.deviceId ?? null, gameId: match?.gameId ?? null, matchReason: match?.reason ?? null, caption: input.caption ?? null,
    status: input.source === "upload" ? "library" : "inbox", uploadedAt: now(),
  }).onConflictDoNothing().returning();
  if (!row) return { screenshot: (await db.select().from(screenshots).where(and(eq(screenshots.userId, userId), eq(screenshots.hash, hash))))[0], duplicate: true };
  return { screenshot: row, duplicate: false };
}

export async function getImage(userId: string, id: string, width: number | null) {
  const [s] = await db.select().from(screenshots).where(and(eq(screenshots.id, id), eq(screenshots.userId, userId)));
  if (!s) return null;
  const file = originalPath(s.hash, s.extension);
  return width ? { data: await resized("shot", s.hash, file, width), mime: "image/webp", hash: s.hash, name: s.originalFilename } : { data: await readFile(file), mime: s.mime, hash: s.hash, name: s.originalFilename };
}

export type ShotFilter = { gameId?: string | null; status?: Screenshot["status"][]; before?: Date | null; month?: { start: Date; end: Date } | null; favourite?: boolean; limit?: number; offset?: number };
export function listScreenshots(userId: string, f: ShotFilter = {}) {
  const c: (SQL | undefined)[] = [
    eq(screenshots.userId, userId), inArray(screenshots.status, f.status ?? ["library", "inbox"]), f.gameId === null ? isNull(screenshots.gameId) : f.gameId ? eq(screenshots.gameId, f.gameId) : undefined,
    f.month ? and(gte(screenshots.capturedAt, f.month.start), lt(screenshots.capturedAt, f.month.end)) : undefined, f.favourite ? eq(screenshots.favourite, true) : undefined,
  ];
  return db.select({ s: screenshots, gameTitle: games.title }).from(screenshots).leftJoin(games, eq(games.id, screenshots.gameId)).where(and(...c)).orderBy(desc(screenshots.capturedAt), desc(screenshots.id)).limit(f.limit ?? 60).offset(f.offset ?? 0);
}
export const countScreenshots = (userId: string, status: Screenshot["status"][] = ["library", "inbox"], gameId?: string) =>
  db.$count(screenshots, and(eq(screenshots.userId, userId), inArray(screenshots.status, status), gameId ? eq(screenshots.gameId, gameId) : undefined));

/** The inbox, one row per game. */
export const inboxGroups = (userId: string) => db.select({ gameId: screenshots.gameId, title: games.title, n: count(), from: min(screenshots.capturedAt), to: max(screenshots.capturedAt) })
  .from(screenshots).leftJoin(games, eq(games.id, screenshots.gameId)).where(and(eq(screenshots.userId, userId), eq(screenshots.status, "inbox"))).groupBy(screenshots.gameId, games.title).orderBy(desc(max(screenshots.capturedAt)));

export async function updateScreenshots(userId: string, ids: string[], patch: Partial<Pick<Screenshot, "gameId" | "status" | "caption" | "favourite" | "spoiler" | "capturedAt">>) {
  if (patch.gameId && !(await db.$count(games, and(eq(games.id, patch.gameId), eq(games.userId, userId))))) throw new UserError("That game is not in your library.");
  await db.update(screenshots).set({ ...patch, ...("gameId" in patch ? { matchReason: patch.gameId ? "Chosen by you" : null } : {}), ...(patch.capturedAt ? { capturedEstimated: false } : {}) }).where(and(eq(screenshots.userId, userId), inArray(screenshots.id, ids)));
}

/** Deletes originals for good. Refused while a journal entry uses one, so entries never lose their pictures. */
export async function deleteOriginals(userId: string, ids: string[]) {
  const used = await db.select({ name: screenshots.originalFilename, title: journalEntries.title }).from(journalScreenshots)
    .innerJoin(screenshots, eq(screenshots.id, journalScreenshots.screenshotId)).innerJoin(journalEntries, eq(journalEntries.id, journalScreenshots.entryId))
    .where(and(eq(screenshots.userId, userId), inArray(screenshots.id, ids))).limit(3);
  if (used.length) throw new UserError(`${used[0].name} is used in your journal entry "${used[0].title ?? "Untitled"}". Remove it from the entry first.`, "in_use");
  const gone = await db.delete(screenshots).where(and(eq(screenshots.userId, userId), inArray(screenshots.id, ids))).returning();
  for (const s of gone) {
    // Another profile may hold the same picture.
    if (!(await db.$count(screenshots, eq(screenshots.hash, s.hash)))) await rm(originalPath(s.hash, s.extension), { force: true });
  }
  return gone.length;
}
export const shotsByIds = (userId: string, ids: string[]) => (ids.length ? db.select().from(screenshots).where(and(eq(screenshots.userId, userId), inArray(screenshots.id, ids))) : Promise.resolve([] as Screenshot[]));
export const usageOf = (id: string) => db.select({ id: journalEntries.id, title: journalEntries.title, entryAt: journalEntries.entryAt }).from(journalScreenshots).innerJoin(journalEntries, and(eq(journalEntries.id, journalScreenshots.entryId), isNull(journalEntries.deletedAt))).where(eq(journalScreenshots.screenshotId, id)).orderBy(sql`${journalEntries.entryAt} desc`);
