import { eq, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { db } from "@/db";
import { achievements, awardCategories, gameOwnership, games, journalEntries, monthlyThemes, users, type Storefront } from "@/db/schema";
import { setClock } from "@/lib/clock";
import { accentFrom } from "@/lib/colour";
import { saveNomination } from "@/modules/awards/service";
import { createFirstUser } from "@/modules/auth/service";
import { abandon, ensureMonth, generateShortlist, getCurrent, getOpenShortlist, reroll, selectGame, setThemeDisabled } from "@/modules/challenge/service";
import { emptyFilters } from "@/modules/challenge/types";
import type { RichNode } from "@/modules/journal/doc";
import { saveEntry } from "@/modules/journal/service";
import { importItems, type LibraryItem } from "@/modules/library/importer";
import { saveCollection, setInCollection } from "@/modules/library/service";
import { setCustomArt } from "@/modules/metadata/artwork";
import { saveReview } from "@/modules/reviews/service";
import { ingest, updateScreenshots } from "@/modules/screenshots/service";
import { getPrefs, updateSettings } from "@/modules/settings/service";
import { completeGame, recordSession, setPlayHistory } from "@/modules/tracking/service";
import { random, scene } from "./demo-art";
import sharp from "sharp";

/** Every game here is invented. Title, store, platform, year, genres, themes, studio, hours to beat, minutes already played. */
const GAMES: [string, Storefront, string, number, string[], string[], string, number, number | null][] = [
  ["The Salt Cathedral", "steam", "PC", 2021, ["Adventure", "Indie"], ["Mystery"], "Low Tide Works", 9, 0], ["Harrowgate Station", "steam", "PC", 2019, ["Shooter"], ["Horror", "Science fiction"], "Cold Harbour", 12, 0], ["Nine Lanterns", "steam", "PC", 2022, ["Role-playing (RPG)"], ["Fantasy"], "Paper Moth", 38, 0],
  ["Orbital Gardener", "steam", "PC", 2023, ["Simulator", "Indie"], ["Science fiction"], "Green Dwarf", 14, 0], ["Red Clay Rally", "steam", "PC", 2018, ["Racing", "Sport"], [], "Dust & Sons", 11, 340], ["A Fox in Winter", "steam", "PC", 2020, ["Platform", "Indie"], ["Fantasy"], "Snowblind", 6, 0],
  ["Kingdoms of Ash", "steam", "PC", 2017, ["Strategy"], ["Historical"], "Bannerman", 42, 1880], ["Signal Lost", "steam", "PC", 2016, ["Adventure"], ["Thriller"], "Low Tide Works", 5, 310], ["The Cartographer's Debt", "steam", "PC", 2024, ["Role-playing (RPG)", "Adventure"], ["Fantasy"], "Paper Moth", 27, 0],
  ["Undertow", "steam", "PC", 2020, ["Adventure", "Indie"], ["Horror"], "Snowblind", 7, 0], ["Brass Pilgrims", "steam", "PC", 2022, ["Strategy", "Turn-based strategy (TBS)"], ["Fantasy"], "Bannerman", 31, 0], ["Midnight at the Aquarium", "steam", "PC", 2021, ["Puzzle", "Indie"], ["Mystery"], "Green Dwarf", 4, 0],
  ["Iron Tide", "steam", "PC", 2015, ["Shooter"], ["Action"], "Cold Harbour", 10, 620], ["Hollow Crown Hotel", "steam", "PC", 2023, ["Adventure"], ["Horror"], "Night Porter", 8, 0], ["Saltmarsh", "steam", "PC", 2024, ["Simulator"], ["Historical"], "Low Tide Works", 20, 0],
  ["The Last Tram", "steam", "PC", 2022, ["Visual Novel", "Indie"], ["Romance"], "Night Porter", 5, 0], ["Gravewell", "steam", "PC", 2018, ["Role-playing (RPG)"], ["Horror", "Fantasy"], "Cold Harbour", 33, 0], ["Parallel Post", "steam", "PC", 2025, ["Puzzle"], ["Comedy"], "Green Dwarf", 6, 0],
  ["Copper Sky", "gog", "PC", 2014, ["Role-playing (RPG)"], ["Science fiction"], "Bannerman", 45, null], ["Baron of the Fens", "gog", "PC", 1998, ["Strategy", "Real Time Strategy (RTS)"], ["Historical"], "Fenland Soft", 25, null], ["Deep Vault", "gog", "PC", 1997, ["Role-playing (RPG)"], ["Fantasy"], "Fenland Soft", 30, null],
  ["Sunken Court", "epic", "PC", 2021, ["Adventure"], ["Mystery"], "Paper Moth", 13, null], ["Velocity Choir", "epic", "PC", 2023, ["Music", "Racing"], ["Science fiction"], "Dust & Sons", 5, null], ["Tundra Line", "epic", "PC", 2020, ["Simulator"], [], "Snowblind", 18, null],
  ["Moonlit Ronin", "romm", "PlayStation 2", 2003, ["Fighting"], ["Historical"], "Kurobi", 8, null], ["Star Courier Zed", "romm", "Super Nintendo", 1994, ["Shooter"], ["Science fiction"], "Kurobi", 3, null], ["Castle of Hours", "romm", "Super Nintendo", 1992, ["Platform"], ["Fantasy"], "Fenland Soft", 5, null], ["Pocket Alchemist", "romm", "Game Boy Advance", 2004, ["Role-playing (RPG)"], ["Fantasy"], "Kurobi", 19, null],
  ["Night Harbour 2", "romm", "PlayStation 2", 2002, ["Adventure"], ["Horror"], "Cold Harbour", 9, null], ["Turbo Grove", "romm", "Game Boy Advance", 2001, ["Racing"], ["Comedy"], "Dust & Sons", 4, null],
];
const THOUGHTS = [
  ["First steps", "I went in knowing nothing, which was the right way to do it. The opening hour takes its time and trusts you to look around. I spent twenty minutes in the first room reading every letter on the desk.", "The sound does most of the work. There is a low hum under everything that stops the moment you find what you are looking for."],
  ["The long middle", "Tonight was all wandering. I missed a door that had been in plain sight since the beginning, and finding it opened up half the map. I laughed out loud.", "I keep thinking about how the light changes as you go lower. Somebody cared a great deal about that."],
  ["Stuck, then not stuck", "An hour of getting nowhere, then I put it down, made tea, and saw the answer as soon as I sat back down. I would like a word with whoever designed that lock.", "It is rare that a game makes me feel clever rather than relieved."],
  ["The end", "Finished it just after midnight with the volume up. I had guessed about half of it and was glad to be wrong about the rest. The last walk back through the places you have already been is worth the whole thing.", "I sat through all of the credits. I do not want to start anything else for a day or two."],
];
const p = (text: string): RichNode => ({ type: "paragraph", content: [{ type: "text", text }] });

export async function seedDemo(options: { months?: number; seed?: number; log?: (m: string) => void } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("Demonstration data is only for development. It will never be added to a production installation.");
  if (await db.$count(users)) throw new Error("This database already has an account. Demonstration data is only added to an empty one.");
  const count = options.months ?? 15, say = options.log ?? (() => undefined), r = random(options.seed ?? 7), tz = "Europe/London", real = DateTime.now().setZone(tz), zero = real.startOf("month").minus({ months: count - 1 }).plus({ hours: 10 });
  const at = (d: DateTime) => { const t = d > real ? real : d; setClock(t.toJSDate()); return t.toJSDate(); };
  try {
    at(zero);
    const { id: userId } = await createFirstUser({ username: "demo", password: "demo-password", displayName: "Robin", timezone: tz });
    await db.update(users).set({ setupCompletedAt: zero.toJSDate(), createdAt: zero.toJSDate() }).where(eq(users.id, userId));
    const items = new Map<string, LibraryItem>(GAMES.map(([title, , platform, releaseYear, genres, themes, dev, hours, played], i) => [title, {
      externalId: String(9_000_000 + i), title, platform, playtimeMinutes: played, lastPlayedAt: played ? zero.minus({ years: 1, days: i * 9 }).toJSDate() : null, hasAchievements: played !== null,
      metadata: { description: `${title} is an invented game that exists only in Gamebound's demonstration library.`, releaseYear, releaseDate: `${releaseYear}-0${1 + (i % 9)}-1${i % 10}`, genres, themes, developers: [dev], publishers: [dev], singlePlayer: true, multiplayer: i % 5 === 0, ttbMain: hours * 60, ttbExtra: Math.round(hours * 90), ttbComplete: hours * 150 },
    }]));
    for (const store of ["steam", "gog", "epic", "romm"] as const) await importItems(userId, store, GAMES.filter((g) => g[1] === store).map((g) => items.get(g[0])!), { complete: true });
    const rows = await db.select({ id: games.id, title: games.title, own: gameOwnership.id, store: gameOwnership.storefront }).from(games).innerJoin(gameOwnership, eq(gameOwnership.gameId, games.id)), hue = (title: string) => (GAMES.findIndex((g) => g[0] === title) * 47 + 20) % 360;
    // Most games without reliable playtime have been confirmed; a few still wait in the review queue.
    await setPlayHistory(userId, rows.filter((g) => g.store !== "steam" && !["Deep Vault", "Tundra Line", "Pocket Alchemist", "Turbo Grove"].includes(g.title)).map((g) => g.id), "unplayed");
    say("Drawing artwork");
    for (const [i, g] of rows.entries()) {
      const cover = await scene(i + 1, 600, 900, hue(g.title), g.title);
      // One game is left without artwork on purpose, because real libraries have those too.
      if (g.title !== "Turbo Grove") { await setCustomArt(userId, g.id, "cover", cover); if (i % 6 !== 5) await setCustomArt(userId, g.id, "banner", await scene(i + 101, 1920, 1080, hue(g.title), undefined)); }
      const { data, info } = await sharp(cover).resize(48, 48, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
      await db.update(games).set({ accent: accentFrom(data, info.channels) }).where(eq(games.id, g.id));
      if (g.store === "steam") await db.insert(achievements).values(["First light", "Off the path", "No stone unturned", "Halfway there", "Quiet hands", "The long way round", "Nothing wasted", "To the end"].map((name, sort) => ({ userId, gameId: g.id, ownershipId: g.own, apiName: `A${sort}`, name, description: ["Finish the opening.", "Find a hidden route.", "Read every note in one area.", "Reach the second half.", "Go an hour without an alarm.", "Take the other road.", "Use every item once.", "See the ending."][sort], globalPercent: 92 - sort * 11, hidden: sort === 7, sort })));
    }
    await db.update(monthlyThemes).set({ enabled: true }).where(eq(monthlyThemes.name, "Horror October"));
    await updateSettings(userId, { selection: { ...(await getPrefs(userId)).settings.selection, birthYear: 1988 } });

    const played = new Map<string, number>();
    /** Time on Steam arrives as a larger total at the next sync; elsewhere it is written down by hand. */
    const play = async (g: { id: string; title: string }, when: DateTime, minutes: number) => {
      const end = at(when), row = rows.find((x) => x.id === g.id)!, item = items.get(g.title)!;
      played.set(g.id, (played.get(g.id) ?? 0) + minutes);
      if (row.store === "steam") { item.playtimeMinutes = (item.playtimeMinutes ?? 0) + minutes; item.lastPlayedAt = end; await importItems(userId, "steam", [item], { complete: false }); }
      else await recordSession(userId, { gameId: g.id, startedAt: new Date(end.getTime() - minutes * 60_000), endedAt: end, platform: item.platform, notes: null });
    };
    const unlock = async (g: { id: string }, upTo: number, when: DateTime) => { await db.update(achievements).set({ unlocked: true, unlockedAt: when.toJSDate() }).where(sql`${achievements.gameId} = ${g.id} and ${achievements.sort} < ${upTo} and not ${achievements.unlocked}`); };
    let shotSeed = 500;
    const shot = async (g: { id: string; title: string }, when: DateTime, inbox = false) => {
      const date = at(when), { screenshot } = await ingest(userId, { data: await scene(++shotSeed, 1920, 1080, (hue(g.title) + r() * 40) % 360), filename: `${when.toFormat("yyyyMMddHHmmss")}_1.jpg`, source: inbox ? "companion" : "upload", tz, modifiedAt: date, gameId: g.id });
      if (r() < 0.35 && !inbox) await updateScreenshots(userId, [screenshot.id], { favourite: true, caption: ["The view from the top", "Worth the climb", "Nobody told me about this room", "Just before it all went wrong"][Math.floor(r() * 4)] });
      return screenshot.id;
    };
    const write = async (g: { id: string; title: string }, n: number, when: DateTime, shots: string[], tags: string[]) => {
      const [title, ...text] = THOUGHTS[n], entryAt = at(when), content: RichNode[] = [p(text[0]), ...(shots.length > 1 ? [{ type: "gallery", attrs: { ids: shots.slice(0, 3) } }] : shots.length ? [{ type: "screenshot", attrs: { id: shots[0], caption: "" } }] : []), p(text[1])];
      if (n === 1) content.push({ type: "blockquote", content: [p("You will know the way back because you will not want to take it.")] });
      if (n === 3) content.push({ type: "spoiler", content: [p("The keeper was the narrator all along.")] });
      const e = await saveEntry(userId, { title, gameId: g.id, content: { type: "doc", content }, entryAt, playtimeMinutes: played.get(g.id) ?? null, sessionMinutes: null, progress: ["Chapter 1", "Chapter 3", "Chapter 4", "Finished"][n], tags }, tz);
      await db.update(journalEntries).set({ createdAt: entryAt, updatedAt: entryAt }).where(eq(journalEntries.id, e.id));
    };
    const story = async (g: { id: string; title: string }, from: DateTime, hours: number, finish: boolean) => {
      const evenings = Math.max(3, Math.min(9, Math.round(hours / 2.5))), step = 22 / evenings; let last = from;
      for (let i = 0; i < evenings; i++) {
        last = from.plus({ days: Math.floor(i * step) + 1 }).set({ hour: 20 + Math.floor(r() * 3), minute: Math.floor(r() * 60) });
        if (last > real) return last;
        await play(g, last, Math.round((hours * 60) / evenings * (0.8 + r() * 0.4)));
        await unlock(g, Math.ceil(((i + 1) / evenings) * (finish ? 8 : 5)), last);
        const shots = r() < 0.6 ? [await shot(g, last.minus({ minutes: 20 })), ...(r() < 0.5 ? [await shot(g, last.minus({ minutes: 9 }))] : [])] : [];
        if (i === 0 || i === Math.floor(evenings / 2) || r() < 0.2) await write(g, i === 0 ? 0 : r() < 0.5 ? 1 : 2, last.plus({ minutes: 15 }), shots, i === 0 ? ["first impressions"] : []);
      }
      return last;
    };
    // finish, finish, unfinished, abandon and finish the replacement, skip, reroll and finish, abandon twice…
    const plan = ["finish", "finish", "unfinished", "replace", "finish", "skip", "reroll", "finish", "finish", "abandon", "finish", "unfinished", "finish", "finish"];
    for (let m = 0; m < count; m++) {
      const start = zero.plus({ months: m }), what = m === count - 1 ? "current" : plan[m % plan.length];
      at(start); await ensureMonth(userId); say(start.toFormat("LLLL yyyy"));
      if (what === "skip") { at(start.plus({ days: 12 })); continue; }
      const pick = async (when: DateTime, drawn = false) => {
        at(when); if (!drawn) await generateShortlist(userId, emptyFilters()).catch(async () => { await setThemeDisabled(userId, true); await generateShortlist(userId, emptyFilters()); });
        const { challenge } = await getCurrent(userId, await getPrefs(userId)), list = (await getOpenShortlist(challenge.id))!.candidates.map((c) => c.game).sort((a, b) => (a.ttbMain ?? 0) - (b.ttbMain ?? 0));
        await selectGame(userId, list[0].id); return list[0];
      };
      let day = start.plus({ days: Math.min(2, Math.max(0, real.diff(start, "days").days - 1)) }), g = await pick(day);
      if (what === "reroll") { at(day.plus({ hours: 2 })); await reroll(userId, { confirmedBarelyPlayed: true }); g = await pick(day.plus({ hours: 2 }), true); }
      if (what === "replace" || what === "abandon") {
        await play(g, day.plus({ days: 2, hours: 9 }), 95); await write(g, 0, day.plus({ days: 2, hours: 10 }), [], ["first impressions"]); at(day.plus({ days: 5 }));
        const { current } = await getCurrent(userId, await getPrefs(userId)); await abandon(userId, { attemptId: current!.attempt.id, reason: "not_enjoying", note: "Beautiful, but the combat never clicked for me." });
        day = day.plus({ days: 5 }); g = await pick(day.plus({ hours: 1 }));
      }
      if (what === "abandon") { await play(g, day.plus({ days: 3, hours: 10 }), 140); continue; }
      const finish = what !== "unfinished" && what !== "current", hours = (g.ttbMain ?? 480) / 60, last = await story(g, day, finish ? hours : Math.min(hours * 0.4, 11), finish);
      if (!finish) continue;
      const done = last.plus({ minutes: 5 }); at(done);
      const { playthroughId } = await completeGame(userId, { gameId: g.id, type: m % 3 ? "main" : "main_extra", completedAt: done.toJSDate(), playtimeMinutes: null, note: null });
      await write(g, 3, done.plus({ minutes: 30 }), [await shot(g, done.minus({ minutes: 4 }))], ["finished", m % 2 ? "late night" : "favourites"]);
      const overall = Math.round((6 + r() * 3.8) * 2) / 2;
      await saveReview(userId, { gameId: g.id, playthroughId, overall, ratings: { gameplay: Math.min(10, overall + 0.5), story: overall, atmosphere: Math.min(10, overall + 1), soundtrack: Math.max(5, overall - 0.5) }, body: { type: "doc", content: [p("It knows exactly what it wants to be and stops when it has said it. I would happily have had another hour, which is a good way to finish.")] }, favouriteMoments: "The walk back down at the end.", liked: "The quiet stretches, and how much it leaves unsaid.", disliked: "The map could be clearer.", wouldRecommend: overall >= 7, wouldReplay: overall >= 8.5, favouriteScreenshotId: null });
    }
    // Something on the side, and pictures waiting to be sorted.
    const kingdoms = rows.find((g) => g.title === "Kingdoms of Ash")!;
    for (let i = 8; i > 0; i--) await play(kingdoms, real.minus({ days: i * 3, hours: 2 }), 70);
    for (let i = 0; i < 5; i++) await shot(kingdoms, real.minus({ days: i, hours: 3 }), true);
    at(real);
    const shelf = await saveCollection(userId, { name: "Rainy Sundays", description: "Short, quiet games for a whole afternoon." });
    await setInCollection(userId, shelf, rows.filter((g) => ["A Fox in Winter", "Midnight at the Aquarium", "The Last Tram", "Parallel Post"].includes(g.title)).map((g) => g.id), true);
    const best = (await db.execute(sql`select r.game_id as id, extract(year from c.completed_at)::int as year from reviews r join completions c on c.playthrough_id = r.playthrough_id where r.user_id = ${userId} order by r.overall desc`)).rows as { id: string; year: number }[], categories = await db.select().from(awardCategories).where(eq(awardCategories.userId, userId)).orderBy(awardCategories.sort);
    for (const year of new Set(best.map((b) => b.year))) { const list = best.filter((b) => b.year === year); if (list.length < 3 || year === real.year) continue; for (const [i, c] of categories.filter((c) => c.kind === "game").slice(0, 6).entries()) await saveNomination(userId, { categoryId: c.id, year, gameId: list[i % list.length].id, screenshotId: null, entryId: null, result: "winner", note: i ? null : "I still think about the ending." }); }
    const thisYear = best.filter((b) => b.year === real.year).slice(0, 3);
    for (const [i, b] of thisYear.entries()) await saveNomination(userId, { categoryId: categories[0].id, year: real.year, gameId: b.id, screenshotId: null, entryId: null, result: i ? "nominee" : "winner", note: i ? null : "Nothing else came close." });
  } finally { setClock(null); }
}
