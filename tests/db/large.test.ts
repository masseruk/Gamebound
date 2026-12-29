import { describe, expect, it } from "vitest";
import { libraryFiltersSchema } from "@/modules/library/filters";
import { browse, facets } from "@/modules/library/service";
import { add, item, newUser, prefs } from "./helpers";

describe("large libraries", () => {
  it("imports, filters and counts 10,000 games quickly", async () => {
    const u = await newUser();
    const many = Array.from({ length: 10_000 }, (_, i) => item(`Title ${i.toString(36)} ${(i * 7919).toString(36)}`, { playtimeMinutes: i % 3 ? 0 : i }, { genres: [["RPG", "Action", "Puzzle"][i % 3]], releaseYear: 1990 + (i % 35) }));
    const timed = async <T>(fn: () => Promise<T>): Promise<[T, number]> => { const t = performance.now(); return [await fn(), performance.now() - t]; };
    const [r, importing] = await timed(() => add(u, many));
    expect(r.added).toBe(10_000);
    const { settings } = await prefs(u);
    const [page, browsing] = await timed(() => browse(u, libraryFiltersSchema.parse({ genre: ["RPG"], sort: "playtime", q: "title" }), settings));
    expect(page.total).toBeGreaterThan(3000);
    const [, counting] = await timed(() => facets(u));
    const [again, resync] = await timed(() => add(u, many));
    expect(again).toMatchObject({ added: 0, updated: 0 });
    process.stdout.write(`10,000 games: import ${Math.round(importing)} ms, repeat ${Math.round(resync)} ms, filtered page ${Math.round(browsing)} ms, facets ${Math.round(counting)} ms\n`);
    expect(browsing).toBeLessThan(1500);
    expect(counting).toBeLessThan(1500);
  }, 110_000);
});
