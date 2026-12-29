import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { achievements, games, jobs, journalEntries, notificationDeliveries, notifications, screenshots, users, watchedFolders } from "@/db/schema";
import { setClock } from "@/lib/clock";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { awardsForYear, saveNomination } from "@/modules/awards/service";
import { createSession, rateLimit, readSession, verifyLogin, endOtherSessions } from "@/modules/auth/service";
import { createBackup, exportJson, listBackups, restoreBackup, verifyBackup } from "@/modules/backup/service";
import { generateShortlist, getOpenShortlist, selectGame } from "@/modules/challenge/service";
import { emptyFilters } from "@/modules/challenge/types";
import { textDoc } from "@/modules/journal/doc";
import { deleteEntry, getDraft, journalTags, listDeleted, listEntries, purgeDeleted, restoreEntry, saveDraft, saveEntry, type DraftPayload, type EntryInput } from "@/modules/journal/service";
import { claimJob, enqueue, failJob, recoverJobs } from "@/modules/jobs/service";
import { memoriesFor } from "@/modules/memories/service";
import { notify } from "@/modules/notifications/service";
import { saveReview } from "@/modules/reviews/service";
import { createPairingCode, deviceFromRequest, listDevices, redeemPairingCode, revokeDevice } from "@/modules/screenshots/devices";
import { addFolder, scanFolder } from "@/modules/screenshots/folders";
import { deleteOriginals, getImage, ingest, updateScreenshots } from "@/modules/screenshots/service";
import { originalPath } from "@/modules/screenshots/storage";
import { updateSettings } from "@/modules/settings/service";
import { challengeStats, monthHistory, streaks, type MonthRow } from "@/modules/stats/service";
import { completeGame, recordSession } from "@/modules/tracking/service";
import { workOnce } from "@/worker/handlers";
import { tick } from "@/worker/tick";
import { add, item, newUser, prefs, unplayed } from "./helpers";

const TZ = "Europe/London";
const picture = (shade: number, format: "png" | "jpeg" = "png") => sharp({ create: { width: 64, height: 36, channels: 3, background: { r: shade, g: 90, b: 120 } } }).toFormat(format).toBuffer();
const entry = (over: Partial<EntryInput> = {}): EntryInput => ({ title: "A day", gameId: null, content: textDoc("Something happened."), entryAt: new Date("2027-03-10T11:00:00Z"), playtimeMinutes: null, sessionMinutes: null, progress: null, tags: [], ...over });
const withGames = async (...titles: string[]) => { const u = await newUser(); await add(u, titles.map((t) => item(t))); const rows = await db.select().from(games).where(eq(games.userId, u)); return { u, id: (t: string) => rows.find((g) => g.title === t)!.id }; };

describe("journal", () => {
  it("links an entry to the month and playthrough it is about, and never changes progress", async () => {
    const u = await newUser(); await add(u, unplayed(6));
    await generateShortlist(u, emptyFilters());
    const { challenge } = await import("@/modules/challenge/service").then(async (m) => m.getCurrent(u, await prefs(u)));
    const shortlist = (await getOpenShortlist(challenge.id))!, pick = shortlist.candidates[0].game.id;
    await selectGame(u, pick);
    const before = (await db.select().from(games).where(eq(games.id, pick)))[0];
    const e = await saveEntry(u, entry({ gameId: pick, playtimeMinutes: 600, entryAt: new Date("2027-03-10T12:00:00Z") }), TZ);
    expect(e).toMatchObject({ challengeId: challenge.id, retrospective: false });
    expect(e.playthroughId).not.toBeNull();
    expect((await db.select().from(games).where(eq(games.id, pick)))[0]).toMatchObject({ status: before.status, playHistory: before.playHistory });
  });
  it("marks an entry about long ago as retrospective, and keeps both dates", async () => {
    const u = await newUser();
    const e = await saveEntry(u, entry({ entryAt: new Date("2019-05-01T12:00:00Z") }), TZ);
    expect(e.retrospective).toBe(true);
    expect([e.entryAt.toISOString().slice(0, 10), e.createdAt.toISOString().slice(0, 10)]).toEqual(["2019-05-01", "2027-03-10"]);
  });
  it("notices when another device changed the entry", async () => {
    const u = await newUser(), e = await saveEntry(u, entry(), TZ), stamp = e.updatedAt.toISOString();
    await saveEntry(u, entry({ id: e.id, title: "Phone", expectedUpdatedAt: stamp }), TZ);
    await expect(saveEntry(u, entry({ id: e.id, title: "Desktop", expectedUpdatedAt: stamp }), TZ)).rejects.toMatchObject({ code: "conflict" });
  });
  it("finds words, by stem and in the title, tag or text", async () => {
    const u = await newUser();
    await saveEntry(u, entry({ title: "Lighthouse", content: textDoc("I was exploring the caves."), tags: ["Cosy"] }), TZ);
    await saveEntry(u, entry({ title: "Other" }), TZ);
    for (const q of ["lighthouse", "explore", "caves"]) expect((await listEntries(u, { q })).length, q).toBe(1);
    expect(await listEntries(u, { tag: (await journalTags(u))[0].id })).toHaveLength(1);
    for (const q of ["'); drop table games; --", "%", "((", "\\"]) await expect(listEntries(u, { q })).resolves.toBeDefined();
  });
  it("can be deleted, brought back, and is gone only after thirty days", async () => {
    const u = await newUser(), e = await saveEntry(u, entry(), TZ);
    await deleteEntry(u, e.id);
    expect(await listEntries(u)).toHaveLength(0);
    await restoreEntry(u, e.id); expect(await listEntries(u)).toHaveLength(1);
    await deleteEntry(u, e.id); await purgeDeleted(); expect(await listDeleted(u)).toHaveLength(1);
    setClock("2027-04-20T12:00:00Z"); await purgeDeleted(); expect(await listDeleted(u)).toHaveLength(0);
  });
  it("keeps a draft until the entry is saved", async () => {
    const u = await newUser(), draftId = crypto.randomUUID();
    const payload = { title: "Half", gameId: null, content: textDoc("Half a thought"), entryAt: "2027-03-10T11:00", playtimeMinutes: null, sessionMinutes: null, progress: "", tags: [] } as DraftPayload;
    await saveDraft(u, { draftId, entryId: null, payload });
    expect((await getDraft(u, { id: draftId }))?.payload).toMatchObject({ title: "Half" });
    await saveEntry(u, entry({ draftId }), TZ);
    expect(await getDraft(u, { id: draftId })).toBeFalsy();
  });
  it("refuses another user's game", async () => {
    const a = await withGames("Amber"), b = await newUser();
    await expect(saveEntry(b, entry({ gameId: a.id("Amber") }), TZ)).rejects.toThrow(/not in your library/);
  });
});

describe("screenshots", () => {
  it("stores a picture once, unaltered, under its own hash", async () => {
    const u = await newUser(), data = await picture(1);
    const first = await ingest(u, { data, filename: "../../x/20270301203015_1.png", source: "upload", tz: TZ });
    const second = await ingest(u, { data, filename: "copy.png", source: "upload", tz: TZ });
    expect([first.duplicate, second.duplicate, second.screenshot.id]).toEqual([false, true, first.screenshot.id]);
    expect(first.screenshot).toMatchObject({ originalFilename: "20270301203015_1.png", capturedEstimated: false, status: "library" });
    expect(readFileSync(originalPath(first.screenshot.hash, "png")).equals(data)).toBe(true);
    expect((await getImage(u, first.screenshot.id, 320))!.mime).toBe("image/webp");
  });
  it("judges files by what they contain", async () => {
    const u = await newUser();
    for (const data of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"), Buffer.from("<html>"), Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(0)]) await expect(ingest(u, { data, filename: "a.png", source: "upload", tz: TZ })).rejects.toThrow();
  });
  it("matches by Steam app, then folder name, then the only game being played", async () => {
    const u = await newUser();
    await add(u, [item("Portal 2", { externalId: "620" }), item("Tunic", { externalId: "553420" })]);
    const reason = async (n: number, over: object) => (await ingest(u, { data: await picture(n), filename: `${n}.png`, source: "folder", tz: TZ, modifiedAt: new Date("2027-03-10T10:30:00Z"), ...over })).screenshot;
    expect(await reason(10, { sourcePath: "/watch/760/remote/620/screenshots/a.jpg" })).toMatchObject({ matchReason: "Steam app ID", status: "inbox" });
    expect(await reason(11, { sourcePath: "/watch/TUNIC/11.png" })).toMatchObject({ matchReason: "Folder name" });
    expect((await reason(12, {})).gameId).toBeNull();
    const [tunic] = await db.select().from(games).where(and(eq(games.userId, u), eq(games.title, "Tunic")));
    await recordSession(u, { gameId: tunic.id, startedAt: new Date("2027-03-10T10:00:00Z"), endedAt: new Date("2027-03-10T11:00:00Z"), platform: null, notes: null });
    setClock("2027-03-10T12:30:00Z");
    expect((await reason(13, {})).gameId).toBe(tunic.id);
  });
  it("cannot be deleted while the journal uses it", async () => {
    const u = await newUser(), { screenshot: s } = await ingest(u, { data: await picture(20), filename: "a.png", source: "upload", tz: TZ });
    const e = await saveEntry(u, entry({ content: { type: "doc", content: [{ type: "screenshot", attrs: { id: s.id } }] } }), TZ);
    await expect(deleteOriginals(u, [s.id])).rejects.toMatchObject({ code: "in_use" });
    await saveEntry(u, entry({ id: e.id }), TZ);
    expect(await deleteOriginals(u, [s.id])).toBe(1);
    expect(() => statSync(originalPath(s.hash, "png"))).toThrow();
  });
  it("belong to one user", async () => {
    const [a, b] = [await newUser(), await newUser()], { screenshot: s } = await ingest(a, { data: await picture(21), filename: "a.png", source: "upload", tz: TZ });
    expect(await getImage(b, s.id, null)).toBeNull();
    await updateScreenshots(b, [s.id], { caption: "mine" });
    expect((await db.select().from(screenshots).where(eq(screenshots.id, s.id)))[0].caption).toBeNull();
  });
});

describe("watched folders", () => {
  const root = path.join(process.env.DATA_DIR!, "watch");
  mkdirSync(root);
  const put = async (file: string, shade: number) => { const full = path.join(root, file); mkdirSync(path.dirname(full), { recursive: true }); writeFileSync(full, await picture(shade)); utimesSync(full, new Date("2027-01-05T10:00:00Z"), new Date("2027-01-05T10:00:00Z")); return full; };
  it("imports new pictures once, and leaves the originals alone", async () => {
    const u = await newUser();
    const file = await put("one/620/a.png", 30); await put("one/thumbnails/a.png", 31); writeFileSync(path.join(root, "one/notes.txt"), "private"); writeFileSync(path.join(root, "one/broken.png"), "no"); utimesSync(path.join(root, "one/broken.png"), 1, 1);
    const f = await addFolder(u, "one"), before = statSync(file);
    expect(await scanFolder(f.id)).toMatchObject({ imported: 1, failed: 1 });
    expect(await scanFolder(f.id)).toMatchObject({ imported: 0, failed: 0, listed: 0 });
    await put("one/620/b.png", 32); utimesSync(path.join(root, "one/620"), new Date(), new Date());
    expect(await scanFolder(f.id)).toMatchObject({ imported: 1 });
    expect(statSync(file).mtimeMs).toBe(before.mtimeMs);
    expect(readdirSync(path.join(root, "one")).sort()).toEqual(["620", "broken.png", "notes.txt", "thumbnails"]);
  });
  it("stays inside the mounted folder", async () => {
    const u = await newUser();
    symlinkSync("/etc", path.join(root, "out"));
    for (const p of ["..", "../..", "/etc", "out", "missing", "one/notes.txt"]) await expect(addFolder(u, p), p).rejects.toThrow();
  });
  it("reports a folder that has gone, and recovers when it returns", async () => {
    const u = await newUser(); await put("nas/a.png", 40);
    const f = await addFolder(u, "nas"); rmSync(path.join(root, "nas"), { recursive: true });
    await scanFolder(f.id);
    expect((await db.select().from(watchedFolders).where(eq(watchedFolders.id, f.id)))[0].lastError).toMatch(/does not exist/);
    await put("nas/a.png", 40);
    expect(await scanFolder(f.id)).toMatchObject({ imported: 1 });
  });
});

describe("companion pairing", () => {
  it("works once, with a token that can be taken back", async () => {
    const u = await newUser(), { code } = await createPairingCode(u);
    const { token } = await redeemPairingCode(code.toLowerCase().replace("-", " "), "PC");
    await expect(redeemPairingCode(code, "PC")).rejects.toThrow(/wrong or has expired/);
    const ask = (t: string) => deviceFromRequest(new Request("http://x", { headers: { authorization: `Bearer ${t}` } }), "screenshots:write");
    expect((await ask(token))?.name).toBe("PC");
    expect(await deviceFromRequest(new Request("http://x", { headers: { authorization: `Bearer ${token}` } }), "journal:read")).toBeNull();
    expect(await ask(token + "x")).toBeNull();
    await revokeDevice(u, (await listDevices(u))[0].id);
    expect(await ask(token)).toBeNull();
  });
});

describe("signing in", () => {
  it("stores no password or token, and limits guesses", async () => {
    const u = await newUser(), [row] = await db.select().from(users).where(eq(users.username, "meg"));
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verifyLogin("MEG", "correct horse battery")).toBeTruthy();
    expect(await verifyLogin("meg", "wrong")).toBeFalsy();
    const one = await createSession(u, "a"), two = await createSession(u, "b");
    const token = (s: unknown) => (typeof s === "string" ? s : (s as { token: string }).token);
    expect(await readSession(token(one))).toBeTruthy();
    await endOtherSessions(u, token(one));
    expect(await readSession(token(two))).toBeNull();
    for (let i = 0; i < 3; i++) await rateLimit(`t:${u}`, 3, 60);
    await expect(rateLimit(`t:${u}`, 3, 60)).rejects.toMatchObject({ code: "rate_limited" });
  });
  it("encrypts connection details so that tampering shows", () => {
    const sealed = encryptJson({ apiKey: "SECRET" });
    expect(sealed).not.toContain("SECRET");
    expect(decryptJson(sealed)).toEqual({ apiKey: "SECRET" });
    const parts = sealed.split("."); parts[3] = Buffer.from("changed").toString("base64url");
    expect(() => decryptJson(parts.join("."))).toThrow();
  });
});

describe("reviews and awards", () => {
  it("keeps the overall score apart from the categories", async () => {
    const { u, id } = await withGames("Amber"), base = { gameId: id("Amber"), playthroughId: null, body: null, favouriteMoments: null, liked: null, disliked: null, wouldRecommend: null, wouldReplay: null, favouriteScreenshotId: null };
    const r = await saveReview(u, { ...base, overall: 9.5, ratings: { story: 4, gameplay: 5, nonsense: 9 } });
    expect(r).toMatchObject({ overall: 9.5, ratings: { story: 4, gameplay: 5 } });
    expect((await saveReview(u, { ...base, overall: 8, ratings: {} })).id).toBe(r.id);
    await expect(saveReview(u, { ...base, overall: 11, ratings: {} })).rejects.toThrow();
    await expect(saveReview(u, { ...base, overall: null, ratings: {} })).rejects.toThrow();
  });
  it("has one winner for each category and year", async () => {
    const { u, id } = await withGames("Amber", "Basalt");
    const { seedAwardCategories } = await import("@/modules/awards/service"); await seedAwardCategories(u, db);
    const [cat] = await awardsForYear(u, 2027);
    for (const t of ["Amber", "Basalt"]) await saveNomination(u, { categoryId: cat.id, year: 2027, gameId: id(t), screenshotId: null, entryId: null, result: "winner", note: null });
    expect((await awardsForYear(u, 2027))[0].nominations.map((n) => [n.gameTitle, n.n.result])).toEqual([["Basalt", "winner"], ["Amber", "runner_up"]]);
  });
});

describe("memories", () => {
  it("shows earlier years on the same day, but not hidden games or this year", async () => {
    const { u, id } = await withGames("Amber", "Basalt");
    for (const [d, g] of [["2025-03-10T12:00:00Z", "Amber"], ["2026-03-10T23:30:00Z", "Amber"], ["2026-03-11T00:30:00Z", "Amber"], ["2025-03-10T12:00:00Z", "Basalt"], ["2027-03-10T10:00:00Z", "Amber"]]) await saveEntry(u, entry({ entryAt: new Date(d), gameId: id(g) }), TZ);
    await db.update(games).set({ hideMemories: true }).where(eq(games.id, id("Basalt")));
    expect((await memoriesFor(u, "2027-03-10", TZ)).map((m) => [m.year, m.gameTitle])).toEqual([[2026, "Amber"], [2025, "Amber"]]);
  });
  it("remembers 29 February", async () => {
    const u = await newUser(); await saveEntry(u, entry({ entryAt: new Date("2024-02-29T12:00:00Z") }), TZ);
    expect(await memoriesFor(u, "2027-02-28", TZ)).toHaveLength(1);
    expect(await memoriesFor(u, "2028-02-28", TZ)).toHaveLength(0);
    expect(await memoriesFor(u, "2028-02-29", TZ)).toHaveLength(1);
  });
});

describe("notifications", () => {
  it("says each thing once, however often it is asked", async () => {
    const u = await newUser("2027-03-10T20:00:00Z"); await add(u, unplayed(6));
    for (let i = 0; i < 3; i++) await tick();
    const rows = await db.select().from(notifications).where(eq(notifications.userId, u));
    expect(rows.filter((n) => n.type === "selection_available")).toHaveLength(1);
    setClock("2027-04-10T20:00:00Z"); await tick(); await tick();
    expect(await db.$count(notifications, and(eq(notifications.userId, u), eq(notifications.type, "selection_available")))).toBe(2);
  });
  it("records a channel that could not be used", async () => {
    const u = await newUser(), { settings } = await prefs(u);
    await updateSettings(u, { notifications: { ...settings.notifications, types: { ...settings.notifications.types, memories: { app: true, push: false, ntfy: true, email: false } } } });
    const n = await notify(u, { type: "memories", key: "x", title: "T", body: "B" });
    expect(await notify(u, { type: "memories", key: "x", title: "T", body: "B" })).toBeNull();
    while (await workOnce()) { /* deliver */ }
    expect(await db.select().from(notificationDeliveries).where(eq(notificationDeliveries.notificationId, n!.id))).toMatchObject([{ channel: "ntfy", status: "failed", error: "ntfy is not set up." }]);
  });
});

describe("background work", () => {
  it("gives a job to one worker only, and retries with a limit", async () => {
    await db.delete(jobs);
    expect(await enqueue("find_duplicates", {}, { uniqueKey: "k", maxAttempts: 2 })).toBeTruthy();
    expect(await enqueue("find_duplicates", {}, { uniqueKey: "k" })).toBeNull();
    const taken = (await Promise.all([claimJob(), claimJob(), claimJob()])).filter(Boolean);
    expect(taken).toHaveLength(1);
    expect(await failJob(taken[0]!, { message: "x", retry: true })).toBe(true);
    await db.update(jobs).set({ runAt: new Date(0) });
    expect(await failJob((await claimJob())!, { message: "x", retry: true })).toBe(false);
  });
  it("picks up what a crash left behind", async () => {
    await db.delete(jobs); await enqueue("find_duplicates"); const j = await claimJob();
    await db.update(jobs).set({ lockedAt: new Date(Date.now() - 60_000) }); await recoverJobs();
    expect((await claimJob())?.id).toBe(j!.id);
  });
});

describe("statistics", () => {
  it("counts runs of months, without the current one breaking them", () => {
    const m = (state: string, ended = true) => ({ state, ended, attempts: [] }) as unknown as MonthRow;
    const done = (x: MonthRow) => x.state === "COMPLETED";
    expect(streaks([m("COMPLETED"), m("COMPLETED"), m("ARCHIVED"), m("COMPLETED"), m("ACTIVE", false)], done)).toEqual({ current: 1, best: 2 });
  });
  it("adds up a finished month", async () => {
    const u = await newUser(); await add(u, unplayed(6)); await generateShortlist(u, emptyFilters());
    const m = await import("@/modules/challenge/service"), { challenge } = await m.getCurrent(u, await prefs(u)), pick = (await getOpenShortlist(challenge.id))!.candidates[0].game.id;
    await selectGame(u, pick); setClock("2027-03-12T12:00:00Z");
    await completeGame(u, { gameId: pick, type: "main", completedAt: new Date("2027-03-12T11:00:00Z"), playtimeMinutes: 300, note: null });
    expect(await challengeStats(u, null)).toMatchObject({ selections: 1, completed: 1, completionRate: 1 });
    expect((await monthHistory(u)).at(-1)).toMatchObject({ month: "2027-03-01", state: "COMPLETED" });
  });
});

describe("backup", () => {
  let u: string, shot: string;
  beforeAll(async () => {
    u = await newUser(); await add(u, unplayed(3));
    const { screenshot: s } = await ingest(u, { data: await picture(77), filename: "keep.png", source: "upload", tz: TZ }); shot = originalPath(s.hash, "png");
    await saveEntry(u, entry({ title: "Before", content: { type: "doc", content: [{ type: "screenshot", attrs: { id: s.id } }] } }), TZ);
    const [g] = await db.select().from(games).where(eq(games.userId, u));
    const own = (await db.query.gameOwnership?.findFirst?.({ where: (o, { eq: is }) => is(o.gameId, g.id) })) ?? null;
    if (own) await db.insert(achievements).values({ userId: u, gameId: g.id, ownershipId: own.id, apiName: "A", name: "A", unlocked: true, sort: 0, unlockEstimated: false, hidden: false });
  });
  it("brings back the database and the pictures, and shares unchanged files between backups", async () => {
    const { name } = await createBackup({ trigger: "manual", includeMedia: true, keep: 5 });
    expect(await verifyBackup(name, { deep: true })).toEqual([]);
    const count = await db.$count(journalEntries);
    await db.update(journalEntries).set({ title: "After" }); await saveEntry(u, entry({ title: "New" }), TZ); rmSync(shot);
    const { keyMatches } = await restoreBackup(name);
    expect(keyMatches).toBe(true);
    expect(await db.$count(journalEntries)).toBe(count);
    expect(await db.$count(journalEntries, eq(journalEntries.title, "Before"))).toBe(1);
    expect(statSync(shot).size).toBeGreaterThan(0);
    const second = await createBackup({ trigger: "manual", includeMedia: true, keep: 1 });
    expect(await listBackups()).toEqual([second.name]);
    expect(await verifyBackup(second.name, { deep: true })).toEqual([]);
  });
  it("changes nothing when the backup is damaged", async () => {
    const [name] = await listBackups(), dir = path.join(process.env.DATA_DIR!, "backups", name), count = await db.$count(journalEntries);
    const media = readdirSync(path.join(dir, "media"), { recursive: true, withFileTypes: true }).find((f) => f.isFile())!, file = path.join(media.parentPath, media.name), good = readFileSync(file);
    writeFileSync(file, Buffer.alloc(good.length));
    await expect(restoreBackup(name)).rejects.toThrow(/nothing was changed/);
    expect(await db.$count(journalEntries)).toBe(count);
    await expect(restoreBackup("../../etc")).rejects.toThrow();
  });
  it("exports readable JSON without secrets", async () => {
    let text = ""; for await (const part of exportJson(u)) text += part;
    const data = JSON.parse(text);
    expect(data.games).toHaveLength(3);
    expect(data.journal_entries.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/password|token_hash|secrets"/i);
  });
});
