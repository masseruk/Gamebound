import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { completions, duplicateSuggestions, gameOwnership, games, gamingSessions, integrationAccounts, journalEntries, jobs, playtimeSnapshots, syncRuns } from "@/db/schema";
import { setClock } from "@/lib/clock";
import { gameAchievements } from "@/modules/achievements/service";
import { connect, enrichBatch, listAccounts, requestSync } from "@/modules/integrations/service";
import { saveEntry } from "@/modules/journal/service";
import { textDoc } from "@/modules/journal/doc";
import { findDuplicates, listSuggestions, mergeGames, separateOwnership } from "@/modules/library/duplicates";
import { libraryFiltersSchema } from "@/modules/library/filters";
import { browse } from "@/modules/library/service";
import { setOverrides, unlockFields } from "@/modules/metadata/service";
import { completeGame, recordSession, setPlayHistory, startTimer, stopTimer } from "@/modules/tracking/service";
import { gamePlaytime } from "@/modules/tracking/playtime";
import { workOnce } from "@/worker/handlers";
import { add, item, newUser, prefs } from "./helpers";

/** Answers for Steam and IGDB, in the shape their documentation describes. Nothing here touches the network. */
const net = vi.hoisted(() => ({ routes: [] as [RegExp, (url: string, body?: string) => unknown][], calls: [] as string[] }));
vi.mock("@/lib/http", async (original) => {
  const real = await original<typeof import("@/lib/http")>();
  const answer = (url: string, body?: string) => {
    net.calls.push(url);
    const hit = net.routes.find(([re]) => re.test(url));
    if (!hit) throw new real.HttpError(`No fixture for ${url}`, 404);
    return hit[1](url, body);
  };
  return { ...real, throttle: () => async () => undefined, fetchJson: async (url: string, o?: { body?: string }) => answer(url, o?.body), fetchUrl: async (url: string, o?: { body?: string }) => ({ status: 200, headers: {}, url, body: Buffer.from(JSON.stringify(answer(url, o?.body))) }) };
});
const { HttpError } = await import("@/lib/http");
const fail = (status: number, after?: number) => () => { throw new HttpError(`Answered with status ${status}.`, status, after); };
const drain = async () => { while (await workOnce()) { /* until the queue is empty */ } };
const owned = (list: { appid: number; name: string; playtime_forever?: number; rtime_last_played?: number; has_community_visible_stats?: boolean }[]) => () => ({ response: { game_count: list.length, games: list } });
const ID = "76561198000000001";
const steam = (over: Record<string, () => unknown> = {}) => {
  net.calls.length = 0;
  net.routes = Object.entries({
    ...over, "ResolveVanityURL": () => ({ response: { success: 1, steamid: ID } }), "GetPlayerSummaries": () => ({ response: { players: [{ personaname: "Meg" }] } }),
    "GetPlayerAchievements": fail(400), "appdetails": () => ({}),
  }).map(([k, v]) => [new RegExp(k), over[k] ?? v]);
};
const list = (userId: string) => db.select().from(games).where(eq(games.userId, userId)).orderBy(games.title);
const copies = (userId: string) => db.select().from(gameOwnership).where(eq(gameOwnership.userId, userId)).orderBy(gameOwnership.title);
const lastRun = async (userId: string) => (await db.select().from(syncRuns).where(eq(syncRuns.userId, userId)).orderBy(syncRuns.createdAt)).at(-1)!;

describe("Steam", () => {
  it("connects, imports, and tells never played from unknown", async () => {
    const u = await newUser();
    steam({ GetOwnedGames: owned([{ appid: 620, name: "Portal 2", playtime_forever: 90, rtime_last_played: 1_700_000_000 }, { appid: 570, name: "Tunic", playtime_forever: 0, rtime_last_played: 0 }, { appid: 1, name: "Portal 2 Soundtrack" }]) });
    expect(await connect(u, "steam", { steamId: "https://steamcommunity.com/id/meg/" }, { apiKey: "SECRETKEY" })).toMatch(/Connected to Meg\. 3 games/);
    const [account] = await listAccounts(u);
    expect(account.config).toMatchObject({ steamId: ID, name: "Meg" });
    expect(JSON.stringify(account)).not.toContain("SECRETKEY");
    expect(JSON.stringify(await db.select().from(integrationAccounts))).not.toContain("SECRETKEY");
    await requestSync(u, "steam", "manual");
    await drain();
    expect(await lastRun(u)).toMatchObject({ status: "succeeded", added: 3 });
    const rows = await list(u);
    expect(rows.map((g) => [g.title, g.playHistory, g.kind])).toEqual([["Portal 2", "played", "game"], ["Portal 2 Soundtrack", "unplayed", "soundtrack"], ["Tunic", "unplayed", "game"]]);
  });
  it("changes nothing when synced twice, and follows later play", async () => {
    const u = await newUser();
    const at = (m: number) => steam({ GetOwnedGames: owned([{ appid: 620, name: "Portal 2", playtime_forever: m }]) });
    at(60); await connect(u, "steam", { steamId: ID }, { apiKey: "k" });
    for (const m of [60, 60, 100]) { at(m); await requestSync(u, "steam", "manual"); await drain(); }
    expect(await copies(u)).toHaveLength(1);
    const shots = await db.select().from(playtimeSnapshots).where(eq(playtimeSnapshots.userId, u)).orderBy(playtimeSnapshots.minutes);
    expect(shots.map((s) => [s.minutes, s.delta])).toEqual([[60, null], [100, 40]]);
  });
  it("marks removed games as no longer owned but keeps them, and refuses an empty answer", async () => {
    const u = await newUser(), two = [{ appid: 1, name: "Amber", playtime_forever: 5 }, { appid: 2, name: "Basalt" }];
    steam({ GetOwnedGames: owned(two) }); await connect(u, "steam", { steamId: ID }, { apiKey: "k" }); await requestSync(u, "steam", "manual"); await drain();
    steam({ GetOwnedGames: owned(two.slice(0, 1)) }); await requestSync(u, "steam", "manual"); await drain();
    expect((await copies(u)).map((c) => c.status)).toEqual(["owned", "removed"]);
    expect(await list(u)).toHaveLength(2);
    steam({ GetOwnedGames: owned([]) }); await requestSync(u, "steam", "manual"); await drain();
    expect((await lastRun(u)).status).toBe("failed");
    expect((await copies(u))[0].status).toBe("owned");
    steam({ GetOwnedGames: owned(two) }); await requestSync(u, "steam", "manual"); await drain();
    expect((await copies(u)).map((c) => c.status)).toEqual(["owned", "owned"]);
  });
  it("explains a private profile and a wrong key, and does not keep trying", async () => {
    const u = await newUser();
    steam({ GetOwnedGames: () => ({ response: {} }) });
    await expect(connect(u, "steam", { steamId: ID }, { apiKey: "k" })).rejects.toThrow(/Game details to Public/);
    steam({ GetOwnedGames: fail(403) });
    await expect(connect(u, "steam", { steamId: ID }, { apiKey: "k" })).rejects.toThrow(/API key/);
    steam({ GetOwnedGames: owned([{ appid: 1, name: "Amber" }]) }); await connect(u, "steam", { steamId: ID }, { apiKey: "k" });
    steam({ GetOwnedGames: fail(401) }); await requestSync(u, "steam", "manual"); await drain();
    expect((await listAccounts(u))[0].status).toBe("auth_error");
    expect((await lastRun(u)).status).toBe("failed");
  });
  it("treats hidden playtime as unknown rather than as never played", async () => {
    const u = await newUser();
    steam({ GetOwnedGames: owned(Array.from({ length: 12 }, (_, i) => ({ appid: i + 1, name: `Game ${String.fromCharCode(65 + i)}`, playtime_forever: 0 }))) });
    await connect(u, "steam", { steamId: ID }, { apiKey: "k" }); await requestSync(u, "steam", "manual"); await drain();
    expect(new Set((await list(u)).map((g) => g.playHistory))).toEqual(new Set(["unknown"]));
    expect((await lastRun(u)).status).toBe("partial");
  });
  it("waits as long as Steam asks, then carries on", async () => {
    const u = await newUser();
    steam({ GetOwnedGames: owned([{ appid: 1, name: "Amber" }]) }); await connect(u, "steam", { steamId: ID }, { apiKey: "k" });
    steam({ GetOwnedGames: fail(429, 120_000) }); await requestSync(u, "steam", "manual"); await drain();
    const [job] = await db.select().from(jobs).where(eq(jobs.uniqueKey, `sync:${u}:steam`));
    expect(job.status).toBe("queued");
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now() + 100_000);
    expect(await requestSync(u, "steam", "manual")).toBe((await lastRun(u)).id);
    steam({ GetOwnedGames: owned([{ appid: 1, name: "Amber" }]) });
    await db.update(jobs).set({ runAt: new Date(0) }).where(eq(jobs.id, job.id)); await drain();
    expect((await lastRun(u)).status).toBe("succeeded");
  });
  it("imports achievements with real, estimated and missing dates", async () => {
    const u = await newUser();
    let two = 0;
    steam({
      GetOwnedGames: owned([{ appid: 620, name: "Portal 2", playtime_forever: 90, rtime_last_played: 1_900_000_000 }]),
      GetPlayerAchievements: () => ({ playerstats: { success: true, achievements: [{ apiname: "A", achieved: 1, unlocktime: 1_600_000_000 }, { apiname: "B", achieved: two, unlocktime: 0 }, { apiname: "C", achieved: 0, unlocktime: 0 }] } }),
      GetSchemaForGame: () => ({ game: { availableGameStats: { achievements: ["A", "B", "C"].map((name) => ({ name, displayName: `Name ${name}`, hidden: name === "C" ? 1 : 0 })) } } }),
      GetGlobalAchievementPercentagesForApp: () => ({ achievementpercentages: { achievements: [{ name: "A", percent: "12.5" }] } }),
    });
    await connect(u, "steam", { steamId: ID }, { apiKey: "k" }); await requestSync(u, "steam", "manual"); await drain();
    const [g] = await list(u);
    expect((await gameAchievements(g.id)).map((a) => [a.apiName, a.unlocked, a.hidden, a.globalPercent])).toEqual([["A", true, false, 12.5], ["B", false, false, null], ["C", false, true, null]]);
    two = 1; await requestSync(u, "steam", "manual"); await drain();
    const b = (await gameAchievements(g.id)).find((a) => a.apiName === "B")!;
    expect(b).toMatchObject({ unlocked: true, unlockEstimated: true });
    expect(b.unlockedAt).not.toBeNull();
  });
});

describe("IGDB", () => {
  const hades = { id: 7, name: "Hades", summary: "Escape.", first_release_date: 1_600_300_800, genres: [{ name: "Roguelike" }], game_modes: [{ name: "Single player" }], platforms: [{ name: "PC (Microsoft Windows)" }] };
  it("fills in details, and never overrules the user's own", async () => {
    const u = await newUser();
    net.routes = [[/oauth2/, () => ({ access_token: "t", expires_in: 5000 })], [/external_games/, () => [{ uid: "1145360", game: 7 }]], [/v4\/games$/, () => [hades]], [/game_time_to_beats/, () => [{ game_id: 7, hastily: 79_200 }]], [/appdetails/, () => ({})]];
    await connect(u, "igdb", {}, { clientId: "a", clientSecret: "b" });
    await add(u, [item("Hades", { externalId: "1145360" })]);
    const [g] = await list(u);
    await setOverrides(u, g.id, { genres: ["Mine"], description: "My words." });
    while (await enrichBatch(u)) { /* until done */ }
    expect((await list(u))[0]).toMatchObject({ igdbId: 7, genres: ["Roguelike", "Mine"], description: "My words.", ttbMain: 1320, releaseYear: 2020 });
    await unlockFields(u, g.id, ["description"]);
    expect((await list(u))[0].description).toBe("Escape.");
  });
  it("uses the usual length where that is all IGDB has, and an edition's original where the edition has none", async () => {
    const u = await newUser();
    net.routes = [[/oauth2/, () => ({ access_token: "t", expires_in: 5000 })], [/external_games/, () => [{ uid: "1", game: 7 }, { uid: "2", game: 21 }, { uid: "3", game: 30 }]],
      [/v4\/games$/, () => [hades, { ...hades, id: 21, name: "Bastion Gold", version_parent: 20 }, { ...hades, id: 30, name: "Pyre" }]],
      [/game_time_to_beats/, () => [{ game_id: 7, normally: 72_000 }, { game_id: 20, hastily: 21_600 }]], [/appdetails/, () => ({})]];
    await connect(u, "igdb", {}, { clientId: "len", clientSecret: "b" });
    await add(u, [item("Hades", { externalId: "1" }), item("Bastion Gold", { externalId: "2" }), item("Pyre", { externalId: "3" })]);
    while (await enrichBatch(u)) { /* until done */ }
    expect(Object.fromEntries((await list(u)).map((g) => [g.title, g.typicalLength]))).toEqual({ Hades: 1200, "Bastion Gold": 360, Pyre: null });
  });
  it("tries again later when the lengths cannot be read, rather than recording none", async () => {
    const u = await newUser();
    net.routes = [[/oauth2/, () => ({ access_token: "t", expires_in: 5000 })], [/external_games/, () => [{ uid: "1", game: 7 }]], [/v4\/games$/, () => [hades]], [/game_time_to_beats/, () => { throw new Error("offline"); }], [/appdetails/, () => ({})]];
    await connect(u, "igdb", {}, { clientId: "len2", clientSecret: "b" });
    await add(u, [item("Hades", { externalId: "1" })]);
    await expect(enrichBatch(u)).rejects.toThrow();
    expect((await list(u))[0].metadataCheckedAt).toBeNull();
  });
  it("leaves a game alone when the title could be several games", async () => {
    const u = await newUser();
    net.routes = [[/oauth2/, () => ({ access_token: "t", expires_in: 5000 })], [/external_games/, () => []], [/v4\/games$/, () => [hades, { ...hades, id: 8 }]], [/game_time_to_beats/, () => []], [/appdetails/, () => ({})]];
    await connect(u, "igdb", {}, { clientId: "c", clientSecret: "b" });
    await add(u, [item("Hades", { platform: "PC" })], "manual");
    while (await enrichBatch(u)) { /* until done */ }
    expect((await list(u))[0].igdbId).toBeNull();
  });
});

describe("one game, several copies", () => {
  it("joins the same title from another PC shop and adds up only once", async () => {
    const u = await newUser();
    await add(u, [item("Celeste", { playtimeMinutes: 100 })]);
    await add(u, [item("Celeste™", { playtimeMinutes: null })], "epic");
    expect(await list(u)).toHaveLength(1);
    expect(await copies(u)).toHaveLength(2);
    const page = await browse(u, libraryFiltersSchema.parse({ store: ["epic"] }), (await prefs(u)).settings);
    expect(page.total).toBe(1);
  });
  it("suggests rather than merges when only the edition differs, and ignores sequels", async () => {
    const u = await newUser();
    await add(u, [item("Dark Souls"), item("Dark Souls Remastered"), item("Dark Souls II"), item("Portal"), item("Portal 2")]);
    expect(await list(u)).toHaveLength(5);
    await findDuplicates(u);
    const s = await listSuggestions(u);
    expect(s.map((x) => [x.a.title, x.b.title].sort())).toEqual([["Dark Souls", "Dark Souls Remastered"]]);
  });
  it("merging moves everything across, and separating undoes the join for good", async () => {
    const u = await newUser(), { timezone } = await prefs(u);
    await add(u, [item("Okami", { playtimeMinutes: 50 })]);
    await add(u, [item("Okami HD", { playtimeMinutes: 10 })], "gog");
    const [a, b] = await list(u);
    const entry = await saveEntry(u, { title: "Ink", gameId: b.id, content: textDoc("Lovely."), entryAt: new Date("2027-03-09T12:00:00Z"), playtimeMinutes: null, sessionMinutes: null, progress: null, tags: [] }, timezone);
    await recordSession(u, { gameId: b.id, startedAt: new Date("2027-03-09T10:00:00Z"), endedAt: new Date("2027-03-09T11:00:00Z"), platform: "PC", notes: null });
    await mergeGames(u, a.id, b.id);
    expect((await db.select().from(journalEntries).where(eq(journalEntries.id, entry.id)))[0].gameId).toBe(a.id);
    expect(await db.$count(gamingSessions, eq(gamingSessions.gameId, a.id))).toBe(1);
    expect((await list(u)).find((g) => g.id === b.id)!.deletedAt).not.toBeNull();
    const gog = (await copies(u)).find((c) => c.storefront === "gog")!;
    const own = await separateOwnership(u, gog.id);
    expect(own).not.toBe(a.id);
    await findDuplicates(u);
    expect(await listSuggestions(u)).toHaveLength(0);
    expect(await db.$count(duplicateSuggestions, eq(duplicateSuggestions.userId, u))).toBe(1);
    await add(u, [item("Okami HD", { playtimeMinutes: 20 })], "gog");
    expect((await copies(u)).find((c) => c.storefront === "gog")!.gameId).toBe(own);
  });
  it("keeps one user's games from another", async () => {
    const [a, b] = [await newUser(), await newUser()];
    await add(a, [item("Amber")]); await add(b, [item("Basalt")]);
    const [x] = await list(a), [y] = await list(b);
    await expect(mergeGames(a, x.id, y.id)).rejects.toThrow();
    await expect(setOverrides(a, y.id, { title: "Mine" })).rejects.toThrow();
    await expect(completeGame(a, { gameId: y.id, type: "main", completedAt: new Date(), playtimeMinutes: null, note: null })).rejects.toThrow();
  });
});

describe("play history and playtime", () => {
  it("never changes the user's own answer about play history", async () => {
    const u = await newUser();
    await add(u, [item("Amber", { playtimeMinutes: null })]);
    const [g] = await list(u);
    expect(g.playHistory).toBe("unknown");
    await setPlayHistory(u, [g.id], "played");
    await add(u, [item("Amber", { playtimeMinutes: 0 })]);
    expect((await list(u))[0].playHistory).toBe("played");
  });
  it("does not count a session twice when the platform counts it too", async () => {
    const u = await newUser();
    await add(u, [item("Amber", { playtimeMinutes: 0 })]);
    const [g] = await list(u), session = { gameId: g.id, startedAt: new Date("2027-03-10T09:00:00Z"), endedAt: new Date("2027-03-10T10:00:00Z"), platform: "PC", notes: null };
    await recordSession(u, { ...session, platformCounted: true });
    await add(u, [item("Amber", { playtimeMinutes: 65 })]);
    expect((await gamePlaytime(u, g.id)).minutes).toBe(65);
    await recordSession(u, { ...session, startedAt: new Date("2027-03-10T10:30:00Z"), endedAt: new Date("2027-03-10T11:00:00Z"), platformCounted: false });
    expect((await gamePlaytime(u, g.id)).minutes).toBe(95);
  });
  it("runs one timer at a time", async () => {
    const u = await newUser();
    await add(u, [item("Amber"), item("Basalt")]);
    const [a, b] = await list(u);
    await startTimer(u, a.id);
    await expect(startTimer(u, b.id)).rejects.toThrow();
    setClock("2027-03-10T12:45:00Z");
    await stopTimer(u);
    expect((await gamePlaytime(u, a.id)).minutes).toBe(45);
  });
  it("can be finished more than once", async () => {
    const u = await newUser();
    await add(u, [item("Amber")]);
    const [g] = await list(u);
    for (const type of ["main", "full"] as const) await completeGame(u, { gameId: g.id, type, completedAt: new Date("2027-03-10T11:00:00Z"), playtimeMinutes: 60, note: null });
    expect(await db.$count(completions, eq(completions.gameId, g.id))).toBe(2);
  });
});
