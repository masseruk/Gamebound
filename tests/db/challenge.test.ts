import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { CHALLENGE_STATES, coinTransactions, completions, gameOwnership, games, journalEntries, monthlyAttempts, monthlyCandidates, monthlyChallenges, monthlyShortlists } from "@/db/schema";
import { setClock } from "@/lib/clock";
import { eligibleCount, eligibleIds, explainEligibility } from "@/modules/challenge/eligibility";
import { TRANSITIONS } from "@/modules/challenge/machine";
import { abandon, ensureMonth, generateShortlist, getCurrent, getOpenShortlist, poolPreview, reroll, rerollStatus, sample, selectGame, setThemeDisabled, stopMonth } from "@/modules/challenge/service";
import { assignTheme, saveTheme } from "@/modules/challenge/themes";
import { emptyFilters, type SelectionFilters } from "@/modules/challenge/types";
import { getBalance } from "@/modules/coins/service";
import { saveEntry } from "@/modules/journal/service";
import { textDoc } from "@/modules/journal/doc";
import { updateSettings } from "@/modules/settings/service";
import { completeGame, recordSession, setGameStatus, setPlayHistory } from "@/modules/tracking/service";
import { add, item, newUser, prefs, unplayed } from "./helpers";

afterEach(() => setClock(null));
const f = (x: Partial<SelectionFilters> = {}) => ({ ...emptyFilters(), ...x });
const challenge = async (u: string) => (await getCurrent(u, await prefs(u))).challenge;
const shortlist = async (u: string) => (await getOpenShortlist((await challenge(u)).id))!;
const ids = async (u: string) => (await shortlist(u)).candidates.map((c) => c.game.id);
const count = async (u: string, x: Partial<SelectionFilters> = {}) => eligibleCount({ userId: u, settings: (await prefs(u)).settings, filters: [f(x)] });
const byTitle = async (u: string, title: string) => (await db.select().from(games).where(and(eq(games.userId, u), eq(games.title, title))))[0];
const refused = (p: Promise<unknown>, code?: string) => expect(p).rejects.toMatchObject({ name: "UserError", ...(code ? { code } : {}) });
async function choose(u: string, n = 10) {
  await add(u, unplayed(n));
  await generateShortlist(u, f());
  const [first] = await ids(u);
  return selectGame(u, first);
}
const done = (gameId: string, completedAt: string) => ({ gameId, type: "main" as const, completedAt: new Date(completedAt), playtimeMinutes: null, note: null });

describe("eligibility", () => {
  it("counts every game that breaks no rule, and explains the rest", async () => {
    const u = await newUser();
    await add(u, [
      item("Fresh"), item("Played", { playtimeMinutes: 5 }), item("Mystery", { playtimeMinutes: null }), item("Arena", {}, { singlePlayer: false, multiplayer: true }), item("Both Modes", {}, { singlePlayer: true, multiplayer: true }),
      item("Fresh Soundtrack"), item("Add-on", {}, { kind: "dlc" }), item("Excluded"), item("Finished"), item("Dropped"), item("Underway"),
    ]);
    const excluded = await byTitle(u, "Excluded");
    await db.update(games).set({ challengeExcluded: true }).where(eq(games.id, excluded.id));
    await setGameStatus(u, [(await byTitle(u, "Finished")).id], "completed");
    await setGameStatus(u, [(await byTitle(u, "Dropped")).id], "abandoned");
    await setGameStatus(u, [(await byTitle(u, "Underway")).id], "playing");
    const { settings } = await prefs(u);
    const eligible = await eligibleIds({ userId: u, settings, filters: [] });
    expect(eligible.sort()).toEqual([(await byTitle(u, "Fresh")).id, (await byTitle(u, "Both Modes")).id].sort());
    const why = async (t: string) => (await explainEligibility(u, (await byTitle(u, t)).id, settings)).reasons.map((r) => r.code);
    expect(await why("Fresh")).toEqual([]);
    expect(await why("Played")).toEqual(["played"]);
    expect(await why("Mystery")).toEqual(["unknown_history"]);
    expect(await why("Arena")).toEqual(["multiplayer_only"]);
    expect(await why("Fresh Soundtrack")).toEqual(["not_a_game"]);
    expect(await why("Add-on")).toEqual(["not_a_game"]);
    expect(await why("Excluded")).toEqual(["excluded"]);
    expect(await why("Finished")).toContain("completed");
    expect(await why("Dropped")).toContain("abandoned");
    expect(await why("Underway")).toContain("in_progress");
  });
  it("lets the user confirm or opt in to games with unknown history", async () => {
    const u = await newUser();
    await add(u, [item("Cartridge", { playtimeMinutes: null, platform: "NES" }), item("Disc", { playtimeMinutes: null, platform: "PlayStation" })], "romm");
    expect(await count(u)).toBe(0);
    await setPlayHistory(u, [(await byTitle(u, "Cartridge")).id], "unplayed");
    expect(await count(u)).toBe(1);
    const { settings } = await prefs(u);
    await updateSettings(u, { selection: { ...settings.selection, includeUnknownHistory: true } });
    expect(await count(u)).toBe(2);
  });
  it("treats one game on several storefronts as one, and a play on any of them as played", async () => {
    const u = await newUser();
    await add(u, [item("Twice Owned")], "steam");
    await add(u, [item("Twice Owned")], "gog");
    expect(await count(u)).toBe(1);
    await add(u, [item("Twice Owned", { playtimeMinutes: 90 })], "steam");
    expect(await count(u)).toBe(0);
  });
  it("drops games that leave the library", async () => {
    const u = await newUser();
    await add(u, [item("Stays"), item("Leaves")], "steam", true);
    await add(u, [item("Stays")], "steam", true);
    expect(await count(u)).toBe(1);
    const [own] = await db.select().from(gameOwnership).where(eq(gameOwnership.gameId, (await byTitle(u, "Leaves")).id));
    expect(own.status).toBe("removed");
  });
  it("filters by length, with unknown lengths included or not", async () => {
    const u = await newUser();
    await add(u, [item("Short", {}, { ttbMain: 240 }), item("Long", {}, { ttbMain: 3000 }), item("Unmeasured")]);
    expect(await count(u, { lengthMax: 300, includeUnknownLength: true })).toBe(2);
    expect(await count(u, { lengthMax: 300, includeUnknownLength: false })).toBe(1);
    expect(await count(u, { lengthMin: 2400, lengthMax: 3600, includeUnknownLength: false })).toBe(1);
  });
  it("suggests which filter to relax, and never offers a core rule", async () => {
    const u = await newUser();
    await add(u, [item("Platformer", {}, { genres: ["Platform"], releaseYear: 2010, releaseDate: "2010-05-01" }), item("Played Puzzle", { playtimeMinutes: 50 }, { genres: ["Puzzle"] })]);
    const r = await poolPreview(u, await prefs(u), f({ genres: ["Puzzle"], yearFrom: 2005 }));
    expect(r.count).toBe(0);
    expect(r.suggestions).toEqual([{ key: "genres", label: "Genre", count: 1 }]);
  });
});

describe("shortlist", () => {
  it("holds five different games and survives being asked for again", async () => {
    const u = await newUser();
    await add(u, unplayed(12));
    await generateShortlist(u, f());
    const first = await ids(u);
    expect(new Set(first).size).toBe(5);
    await refused(generateShortlist(u, f()), "invalid_transition");
    expect(await ids(u)).toEqual(first);
  });
  it("shows what there is when fewer than five are eligible, and refuses when there are none", async () => {
    const u = await newUser();
    await refused(generateShortlist(u, f()), "no_games");
    expect((await challenge(u)).state).toBe("AVAILABLE");
    await add(u, unplayed(3));
    await generateShortlist(u, f());
    expect(await ids(u)).toHaveLength(3);
  });
  it("gives duplicate ownership no extra weight", async () => {
    const u = await newUser();
    await add(u, unplayed(6));
    for (const region of ["USA", "Europe", "Japan"]) await add(u, [item("Cartridge Quest", { externalId: region, region, platform: "NES" })], "romm");
    const pool = await eligibleIds({ userId: u, settings: (await prefs(u)).settings, filters: [] });
    expect(pool).toHaveLength(7);
    expect(new Set(pool).size).toBe(7);
  });
  it("samples without bias", () => {
    const hits = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 20_000; i++) for (const x of sample([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 5)) hits[x]++;
    for (const h of hits) expect(Math.abs(h - 10_000)).toBeLessThan(400);
  });
  it("only accepts a game from the shortlist, and only while it is still eligible", async () => {
    const u = await newUser();
    await add(u, unplayed(10));
    await generateShortlist(u, f());
    const listed = await ids(u);
    const other = (await db.select().from(games).where(eq(games.userId, u))).find((g) => !listed.includes(g.id))!;
    await refused(selectGame(u, other.id));
    await recordSession(u, { gameId: listed[0], startedAt: new Date("2027-03-10T10:00:00Z"), endedAt: new Date("2027-03-10T11:00:00Z"), platform: null, notes: null });
    await refused(selectGame(u, listed[0]), "not_eligible");
    await selectGame(u, listed[1]);
    expect((await challenge(u)).state).toBe("ACTIVE");
  });
  it("records what was known at the time of choosing", async () => {
    const u = await newUser();
    const a = await choose(u);
    expect(a.eligibility.playHistory).toBe("unplayed");
    expect(a.baseline.importedMinutes).toBe(0);
    expect(a.selectedAt.toISOString()).toBe("2027-03-10T12:00:00.000Z");
    expect((await db.select().from(games).where(eq(games.id, a.gameId)))[0].status).toBe("playing");
  });
});

describe("reroll", () => {
  it("replaces the shortlist once, avoiding games already shown", async () => {
    const u = await newUser();
    await add(u, unplayed(12));
    await generateShortlist(u, f());
    const first = await ids(u);
    await reroll(u, {});
    const second = await ids(u);
    expect(second.some((id) => first.includes(id))).toBe(false);
    await refused(reroll(u, {}), "reroll_refused");
  });
  it("repeats candidates only when it must", async () => {
    const u = await newUser();
    await add(u, unplayed(7));
    await generateShortlist(u, f());
    const first = await ids(u);
    await reroll(u, {});
    const second = await ids(u);
    expect(second).toHaveLength(5);
    expect(second.filter((id) => !first.includes(id))).toHaveLength(2);
  });
  it("can undo a fresh choice, and the game stays available for later months", async () => {
    const u = await newUser();
    const a = await choose(u);
    setClock("2027-03-10T20:00:00Z");
    await reroll(u, {});
    expect((await challenge(u)).state).toBe("SHORTLIST_GENERATED");
    const [game] = await db.select().from(games).where(eq(games.id, a.gameId));
    expect(game.status).toBe("unplayed");
    setClock("2027-04-02T12:00:00Z");
    expect(await eligibleIds({ userId: u, settings: (await prefs(u)).settings, filters: [] })).toContain(a.gameId);
  });
  it("closes after 24 hours", async () => {
    const u = await newUser();
    await choose(u);
    setClock("2027-03-11T12:00:01Z");
    await refused(reroll(u, {}), "reroll_refused");
  });
  it("closes after 30 minutes of new playtime", async () => {
    const u = await newUser();
    const a = await choose(u);
    const [own] = await db.select().from(gameOwnership).where(eq(gameOwnership.gameId, a.gameId));
    setClock("2027-03-10T14:00:00Z");
    await add(u, [item(own.title, { playtimeMinutes: 29 })]);
    expect((await rerollStatus(await challenge(u), await prefs(u))).allowed).toBe(true);
    await add(u, [item(own.title, { playtimeMinutes: 30 })]);
    await refused(reroll(u, {}), "reroll_refused");
  });
  it("asks for confirmation when playtime cannot be measured", async () => {
    const u = await newUser();
    await add(u, unplayed(12).map((i) => ({ ...i, playtimeMinutes: null, platform: "NES" })), "romm");
    await setPlayHistory(u, (await db.select().from(games).where(eq(games.userId, u))).map((g) => g.id), "unplayed");
    await generateShortlist(u, f());
    await selectGame(u, (await ids(u))[0]);
    await refused(reroll(u, {}), "confirm_playtime");
    await reroll(u, { confirmedBarelyPlayed: true });
  });
  it("is not restored by abandoning", async () => {
    const u = await newUser();
    await add(u, unplayed(18));
    await generateShortlist(u, f());
    await reroll(u, {});
    const a = await selectGame(u, (await ids(u))[0]);
    await abandon(u, { attemptId: a.id, reason: null, note: null });
    await generateShortlist(u, f());
    await refused(reroll(u, {}), "reroll_refused");
  });
});

describe("coins and endings", () => {
  it("charges for abandonment, keeps the history and allows a replacement", async () => {
    const u = await newUser();
    const a = await choose(u);
    await saveEntry(u, { title: "First night", gameId: a.gameId, content: textDoc("Not for me."), entryAt: new Date("2027-03-10T12:00:00Z"), playtimeMinutes: null, sessionMinutes: null, progress: null, tags: [] }, "Europe/London");
    await abandon(u, { attemptId: a.id, reason: "not_enjoying", note: "Too many menus" });
    expect(await getBalance(u)).toBe(0);
    expect((await challenge(u)).state).toBe("REPLACEMENT_AVAILABLE");
    const [row] = await db.select().from(monthlyAttempts).where(eq(monthlyAttempts.id, a.id));
    expect(row).toMatchObject({ status: "abandoned", abandonReason: "not_enjoying", abandonNote: "Too many menus" });
    expect(await db.$count(journalEntries, eq(journalEntries.gameId, a.gameId))).toBe(1);
    await generateShortlist(u, f());
    expect(await ids(u)).not.toContain(a.gameId);
  });
  it("refuses abandonment without enough coins, but still lets the user stop for free", async () => {
    const u = await newUser();
    const a = await choose(u, 18);
    await abandon(u, { attemptId: a.id, reason: null, note: null });
    await generateShortlist(u, f());
    const b = await selectGame(u, (await ids(u))[0]);
    await refused(abandon(u, { attemptId: b.id, reason: null, note: null }), "insufficient_coins");
    expect((await challenge(u)).state).toBe("ACTIVE");
    await stopMonth(u, { reason: "time", note: null });
    expect((await challenge(u)).state).toBe("CLOSED");
    expect(await getBalance(u)).toBe(0);
    await refused(generateShortlist(u, f()), "invalid_transition");
  });
  it("pays one coin for completion and offers nothing more that month", async () => {
    const u = await newUser();
    const a = await choose(u);
    setClock("2027-03-12T12:00:00Z");
    const r = await completeGame(u, done(a.gameId, "2027-03-12T11:00:00Z"));
    expect(r.challenge).toMatchObject({ coins: 1, balance: 3 });
    expect((await challenge(u)).state).toBe("COMPLETED");
    await refused(generateShortlist(u, f()), "invalid_transition");
    // Completing again, or changing the status back and forth, earns nothing.
    await setGameStatus(u, [a.gameId], "playing");
    expect((await completeGame(u, done(a.gameId, "2027-03-12T11:30:00Z"))).challenge).toBeNull();
    expect(await getBalance(u)).toBe(3);
    expect(await db.$count(completions, eq(completions.gameId, a.gameId))).toBe(2);
  });
  it("pays once when a replacement is completed", async () => {
    const u = await newUser();
    const a = await choose(u, 15);
    await abandon(u, { attemptId: a.id, reason: null, note: null });
    await generateShortlist(u, f());
    const b = await selectGame(u, (await ids(u))[0]);
    await completeGame(u, done(b.gameId, "2027-03-10T12:00:00Z"));
    expect(await getBalance(u)).toBe(1);
    expect((await db.select().from(coinTransactions).where(eq(coinTransactions.userId, u))).map((t) => t.type).sort()).toEqual(["abandonment", "completion_reward", "opening_balance"]);
  });
  it("never goes over the maximum balance", async () => {
    const u = await newUser();
    await updateSettings(u, { economy: { startingBalance: 2, maxBalance: 2, completionReward: 1, abandonCost: 2 } });
    const a = await choose(u);
    expect((await completeGame(u, done(a.gameId, "2027-03-10T12:00:00Z"))).challenge).toMatchObject({ coins: 0, balance: 2 });
  });
  it("completing an ordinary game earns nothing", async () => {
    const u = await newUser();
    await add(u, unplayed(3));
    const g = await byTitle(u, "Amber");
    expect((await completeGame(u, done(g.id, "2027-03-10T12:00:00Z"))).challenge).toBeNull();
    expect(await getBalance(u)).toBe(2);
  });
  it("keeps the ledger append-only", async () => {
    const u = await newUser();
    await expect(db.update(coinTransactions).set({ amount: 99 }).where(eq(coinTransactions.userId, u))).rejects.toThrow();
    await expect(db.delete(coinTransactions).where(eq(coinTransactions.userId, u))).rejects.toThrow();
  });
});

describe("simultaneous requests", () => {
  const outcome = async (work: Promise<unknown>[]) => { const r = await Promise.allSettled(work); return r.filter((x) => x.status === "fulfilled").length; };
  it("draws one shortlist, makes one choice and charges once", async () => {
    const u = await newUser();
    await add(u, unplayed(15));
    expect(await outcome(Array.from({ length: 6 }, () => generateShortlist(u, f())))).toBe(1);
    const c = await challenge(u);
    expect(await db.$count(monthlyShortlists, eq(monthlyShortlists.challengeId, c.id))).toBe(1);
    const options = await ids(u);
    expect(await outcome(options.map((id) => selectGame(u, id)))).toBe(1);
    const [a] = await db.select().from(monthlyAttempts).where(eq(monthlyAttempts.challengeId, c.id));
    expect(await outcome(Array.from({ length: 6 }, () => abandon(u, { attemptId: a.id, reason: null, note: null })))).toBe(1);
    expect(await getBalance(u)).toBe(0);
  });
  it("rerolls once and rewards once", async () => {
    const u = await newUser();
    await add(u, unplayed(20));
    await generateShortlist(u, f());
    expect(await outcome(Array.from({ length: 5 }, () => reroll(u, {})))).toBe(1);
    const a = await selectGame(u, (await ids(u))[0]);
    await outcome(Array.from({ length: 5 }, () => completeGame(u, done(a.gameId, "2027-03-10T12:00:00Z"))));
    expect(await getBalance(u)).toBe(3);
  });
  it("creates one month when several requests notice it at once", async () => {
    const u = await newUser();
    setClock("2027-04-01T09:00:00Z");
    await Promise.all(Array.from({ length: 6 }, () => ensureMonth(u)));
    expect(await db.$count(monthlyChallenges, eq(monthlyChallenges.userId, u))).toBe(2);
  });
});

describe("rollover", () => {
  const months = async (u: string) => (await db.select().from(monthlyChallenges).where(eq(monthlyChallenges.userId, u))).sort((a, b) => (a.month < b.month ? -1 : 1)).map((c) => `${c.month.slice(0, 7)} ${c.state}`);
  it("starts with the month of installation, even part-way through", async () => {
    const u = await newUser("2027-03-17T12:00:00Z");
    expect(await months(u)).toEqual(["2027-03 AVAILABLE"]);
  });
  it("records an unfinished game and does not carry it forward", async () => {
    const u = await newUser();
    const a = await choose(u);
    setClock("2027-04-01T00:30:00+01:00");
    const c = await ensureMonth(u);
    expect(c).toMatchObject({ month: "2027-04-01", state: "AVAILABLE", rerollUsedAt: null });
    expect(await months(u)).toEqual(["2027-03 UNFINISHED", "2027-04 AVAILABLE"]);
    expect((await db.select().from(games).where(eq(games.id, a.gameId)))[0].status).toBe("playing");
  });
  it("leaves the old result alone when the game is finished later", async () => {
    const u = await newUser();
    const a = await choose(u);
    setClock("2027-04-09T12:00:00Z");
    await ensureMonth(u);
    const r = await completeGame(u, done(a.gameId, "2027-04-09T11:00:00Z"));
    expect(r.challenge).toBeNull();
    expect(await getBalance(u)).toBe(2);
    expect((await months(u))[0]).toBe("2027-03 UNFINISHED");
    expect((await db.select().from(monthlyAttempts).where(eq(monthlyAttempts.id, a.id)))[0].status).toBe("unfinished");
  });
  it("closes the month correctly when the completion itself is the first request after midnight", async () => {
    const u = await newUser();
    const a = await choose(u);
    setClock("2027-04-01T08:00:00Z");
    expect((await completeGame(u, done(a.gameId, "2027-03-31T22:00:00Z"))).challenge).toBeNull();
    expect((await months(u))[0]).toBe("2027-03 UNFINISHED");
    expect(await db.$count(completions, eq(completions.gameId, a.gameId))).toBe(1);
  });
  it("catches up after months offline, including across New Year", async () => {
    const u = await newUser("2027-11-20T12:00:00Z");
    await choose(u);
    setClock("2028-02-29T12:00:00Z");
    await ensureMonth(u);
    expect(await months(u)).toEqual(["2027-11 UNFINISHED", "2027-12 ARCHIVED", "2028-01 ARCHIVED", "2028-02 AVAILABLE"]);
    const [nov] = await db.select().from(monthlyChallenges).where(and(eq(monthlyChallenges.userId, u), eq(monthlyChallenges.month, "2027-11-01")));
    expect(nov.endedAt!.toISOString()).toBe("2027-12-01T00:00:00.000Z");
  });
  it("counts playtime up to the end of the month when closing it late", async () => {
    const u = await newUser();
    const a = await choose(u);
    const [own] = await db.select().from(gameOwnership).where(eq(gameOwnership.gameId, a.gameId));
    setClock("2027-03-20T12:00:00Z");
    await add(u, [item(own.title, { playtimeMinutes: 100 })]);
    setClock("2027-04-05T12:00:00Z");
    await add(u, [item(own.title, { playtimeMinutes: 400 })]);
    await ensureMonth(u);
    expect((await db.select().from(monthlyAttempts).where(eq(monthlyAttempts.id, a.id)))[0]).toMatchObject({ challengeMinutes: 100, finalPlaytimeMinutes: 100 });
  });
  it("turns at local midnight during summer time and in other zones", async () => {
    const london = await newUser("2027-05-10T12:00:00Z");
    setClock("2027-05-31T22:59:00Z"); // 23:59 BST
    expect((await ensureMonth(london)).month).toBe("2027-05-01");
    setClock("2027-05-31T23:01:00Z"); // 00:01 BST on 1 June
    expect((await ensureMonth(london)).month).toBe("2027-06-01");
    const tokyo = await newUser("2027-05-31T16:00:00Z", "Asia/Tokyo");
    expect((await challenge(tokyo)).month).toBe("2027-06-01");
  });
  it("does not reopen a month when the clock goes back", async () => {
    const u = await newUser("2027-04-02T12:00:00Z");
    setClock("2027-03-30T12:00:00Z");
    expect((await ensureMonth(u)).month).toBe("2027-04-01");
    expect(await months(u)).toEqual(["2027-04 AVAILABLE"]);
  });
  it("does not let a retrospective entry change a result", async () => {
    const u = await newUser("2027-02-10T12:00:00Z");
    const a = await choose(u);
    setClock("2028-12-05T12:00:00Z");
    await ensureMonth(u);
    const e = await saveEntry(u, { title: "Looking back", gameId: a.gameId, content: textDoc("Nearly two years on."), entryAt: new Date("2027-02-15T12:00:00Z"), playtimeMinutes: null, sessionMinutes: null, progress: null, tags: [] }, "Europe/London");
    expect(e).toMatchObject({ retrospective: true, challengeId: a.challengeId });
    expect(e.createdAt.toISOString()).toBe("2028-12-05T12:00:00.000Z");
    expect((await months(u))[0]).toBe("2027-02 UNFINISHED");
  });
});

describe("themes", () => {
  it("narrow the pool without loosening the core rules, and are recorded with the choice", async () => {
    const u = await newUser("2027-10-03T12:00:00Z");
    await add(u, [item("Haunted", {}, { themes: ["Horror"] }), item("Played Horror", { playtimeMinutes: 20 }, { themes: ["Horror"] }), item("Sunny", {}, { themes: ["Comedy"] })]);
    await saveTheme(u, { name: "Horror October", description: null, filters: f({ themes: ["horror"] }), repeatMonth: 10, enabled: true });
    expect((await poolPreview(u, await prefs(u), f())).count).toBe(1);
    await generateShortlist(u, f());
    const a = await selectGame(u, (await ids(u))[0]);
    expect(a.theme?.name).toBe("Horror October");
  });
  it("can be switched off for a month, and a specific month beats a yearly one", async () => {
    const u = await newUser("2027-10-03T12:00:00Z");
    await add(u, [item("Haunted", {}, { themes: ["Horror"] }), item("Sunny", {}, { themes: ["Comedy"] })]);
    await saveTheme(u, { name: "Yearly", description: null, filters: f({ themes: ["Horror"] }), repeatMonth: 10, enabled: true });
    const laugh = await saveTheme(u, { name: "Laughs", description: null, filters: f({ themes: ["Comedy"] }), repeatMonth: null, enabled: true });
    await assignTheme(u, "2027-10-01", laugh.id);
    expect((await getCurrent(u, await prefs(u))).theme?.name).toBe("Laughs");
    await setThemeDisabled(u, true);
    expect((await poolPreview(u, await prefs(u), f())).count).toBe(2);
  });
});

describe("state machine", () => {
  it("is enforced by the database exactly as the application defines it", async () => {
    const u = await newUser();
    const c = await challenge(u);
    const allowed = new Set(Object.entries(TRANSITIONS).flatMap(([from, events]) => Object.values(events).map((to) => `${from}>${to}`)));
    const agreed: string[] = [], actual: string[] = [];
    for (const from of CHALLENGE_STATES) for (const to of CHALLENGE_STATES) {
      if (from === to) continue;
      if (allowed.has(`${from}>${to}`)) agreed.push(`${from}>${to}`);
      const month = `20${40 + CHALLENGE_STATES.indexOf(from)}-0${CHALLENGE_STATES.indexOf(to) + 1}-01`;
      const [row] = await db.insert(monthlyChallenges).values({ userId: c.userId, month, state: from, endedAt: new Date() }).returning();
      await db.delete(monthlyChallenges).where(eq(monthlyChallenges.id, row.id));
      const [live] = await db.insert(monthlyChallenges).values({ userId: c.userId, month, state: from }).returning();
      if (await db.update(monthlyChallenges).set({ state: to }).where(eq(monthlyChallenges.id, live.id)).then(() => true, () => false)) actual.push(`${from}>${to}`);
      await db.delete(monthlyChallenges).where(eq(monthlyChallenges.id, live.id));
    }
    expect(actual.sort()).toEqual(agreed.sort());
  });
  it("freezes a month once it has ended", async () => {
    const u = await newUser();
    setClock("2027-04-02T12:00:00Z");
    await ensureMonth(u);
    await expect(db.update(monthlyChallenges).set({ state: "COMPLETED" }).where(and(eq(monthlyChallenges.userId, u), eq(monthlyChallenges.month, "2027-03-01")))).rejects.toThrow();
  });
  it("allows only one active attempt", async () => {
    const u = await newUser();
    const a = await choose(u);
    const copy = { ...a, id: undefined };
    await expect(db.insert(monthlyAttempts).values({ ...copy, sequence: 2 })).rejects.toThrow();
    expect(await db.$count(monthlyCandidates)).toBeGreaterThan(0);
  });
});
