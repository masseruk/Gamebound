import { readFile } from "node:fs/promises";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db";
import { filterPresets, gameOverrides, games } from "@/db/schema";
import { mergeGames } from "@/modules/library/duplicates";
import { libraryFiltersSchema } from "@/modules/library/filters";
import { addManualGame, browse, facets, savePreset } from "@/modules/library/service";
import { addGenres, deleteGenre, listOwnGenres, saveGenre } from "@/modules/metadata/genres";
import { lockedFields, resolveMetadata, saveMetadata, setOverrides } from "@/modules/metadata/service";
import { newUser, prefs } from "./helpers";

const game = async (userId: string, title: string, genres: string[] = []) => {
  const id = await addManualGame(userId, { title, platform: "PC", status: "unknown", metadata: {} });
  await saveMetadata(id, "igdb", { genres }); await resolveMetadata(id);
  return id;
};
const genresOf = async (id: string) => (await db.select({ g: games.genres }).from(games).where(eq(games.id, id)))[0].g;
const one = async (userId: string) => (await listOwnGenres(userId))[0];

describe("genres of one's own", () => {
  it("can be made before any game has them, and are offered at once", async () => {
    const u = await newUser();
    await saveGenre(u, { name: "  Cosy   evenings " });
    expect(await one(u)).toMatchObject({ name: "Cosy evenings", count: 0 });
    expect((await facets(u)).genres).toContainEqual({ value: "Cosy evenings", n: 0 });
    await expect(saveGenre(u, { name: "COSY EVENINGS" })).rejects.toThrow("already");
  });
  it("join the source's genres, and survive when the source changes its mind", async () => {
    const u = await newUser(), a = await game(u, "Alpha", ["RPG"]), b = await game(u, "Beta");
    await addGenres(u, [a, b], ["Cosy", "rpg"]); await addGenres(u, [a], ["cosy"]);
    expect(await genresOf(a)).toEqual(["RPG", "Cosy"]);
    expect([...(await genresOf(b))].sort()).toEqual(["Cosy", "RPG"]);
    expect(await lockedFields(a)).toEqual([]);
    await saveMetadata(a, "igdb", { genres: ["Strategy"] }); await resolveMetadata(a);
    expect([...(await genresOf(a))].sort()).toEqual(["Cosy", "RPG", "Strategy"]);
    expect((await browse(u, libraryFiltersSchema.parse({ genre: "cosy" }), (await prefs(u)).settings)).total).toBe(2);
  });
  it("come from a new word on a game's page without locking the rest, and leave when removed there", async () => {
    const u = await newUser(), a = await game(u, "Alpha", ["RPG", "Indie"]);
    await setOverrides(u, a, { genres: ["RPG", "Indie", "Cosy"] });
    expect(await genresOf(a)).toEqual(["RPG", "Indie", "Cosy"]);
    expect(await lockedFields(a)).toEqual([]);
    await setOverrides(u, a, { genres: ["RPG", "Cosy"] });
    expect(await genresOf(a)).toEqual(["RPG", "Cosy"]); expect(await lockedFields(a)).toEqual(["genres"]);
    await setOverrides(u, a, { genres: ["RPG"] });
    expect(await genresOf(a)).toEqual(["RPG"]); expect(await one(u)).toMatchObject({ name: "Cosy", count: 0 });
  });
  it("are renamed everywhere, saved filters included, and deleted without touching the games", async () => {
    const u = await newUser(), a = await game(u, "Alpha", ["RPG"]);
    await addGenres(u, [a], ["Cosy"]); await savePreset(u, "library", "Mine", { genre: ["Cosy", "RPG"] });
    const { id } = await one(u);
    await expect(saveGenre(u, { id, name: "rpg" })).rejects.toThrow("already");
    await saveGenre(u, { id, name: "Comfort" });
    expect(await genresOf(a)).toEqual(["RPG", "Comfort"]);
    expect((await db.select().from(filterPresets).where(eq(filterPresets.userId, u)))[0].filters).toMatchObject({ genre: ["Comfort", "RPG"] });
    const stranger = await newUser();
    await expect(saveGenre(stranger, { id, name: "Stolen" })).rejects.toThrow(); await deleteGenre(stranger, id);
    await addGenres(stranger, [a], ["Stolen"]);
    expect(await genresOf(a)).toEqual(["RPG", "Comfort"]);
    await deleteGenre(u, id);
    expect(await genresOf(a)).toEqual(["RPG"]); expect(await listOwnGenres(u)).toEqual([]);
  });
  it("follow a game that is merged", async () => {
    const u = await newUser(), a = await game(u, "Alpha", ["RPG"]), b = await game(u, "Beta");
    await addGenres(u, [b], ["Cosy"]); await mergeGames(u, a, b);
    expect(await genresOf(a)).toEqual(["RPG", "Cosy"]);
  });
  it("include the ones typed before this version", async () => {
    const u = await newUser(), a = await game(u, "Alpha", ["RPG"]);
    await db.insert(gameOverrides).values({ gameId: a, field: "genres", value: ["RPG", "Cosy"] });
    const statements = (await readFile("drizzle/0003_own_genres.sql", "utf8")).split("--> statement-breakpoint").slice(-3);
    for (const s of statements) await db.execute(sql.raw(s));
    await resolveMetadata(a);
    expect(await one(u)).toMatchObject({ name: "Cosy", count: 1 });
    expect(await genresOf(a)).toEqual(["RPG", "Cosy"]);
    expect((await db.select().from(gameOverrides).where(and(eq(gameOverrides.gameId, a), eq(gameOverrides.field, "genres"))))[0].value).toEqual(["RPG"]);
  });
});
