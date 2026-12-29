import { explainStart } from "@/db/ready";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accentFrom, accessibleAccent, contrast, SURFACES } from "@/lib/colour";
import { fetchJson, fetchUrl, HttpError, isPrivateAddress } from "@/lib/http";
import { addMonths, daysRemaining, fromLocalInput, monthBounds, monthKey, toLocalInput } from "@/lib/time";
import { parseCsv, parseLibraryFile } from "@/modules/integrations/file-import";
import { confidentMatch, mapIgdbGame } from "@/modules/integrations/igdb";
import { parseSteamDate } from "@/modules/integrations/steam";
import { backoffMs } from "@/modules/jobs/service";
import { countWords, docRefs, docText, isSafeLink, sanitizeDoc } from "@/modules/journal/doc";
import { editionWords, guessKind, normalizeTitle, titleSimilarity } from "@/modules/library/normalize";
import { anniversaryDays } from "@/modules/memories/service";
import { isRating } from "@/modules/reviews/service";
import { appIdFromPath, dateFromExif, dateFromName } from "@/modules/screenshots/service";

const LONDON = "Europe/London";

describe("titles", () => {
  it("treats spelling variants of one title alike", () => {
    for (const [a, b] of [["The Witcher® III – Wild Hunt", "witcher 3: wild hunt"], ["Celeste™", "Celeste"], ["Pokémon Red", "POKEMON RED"], ["Baldur's Gate & Co", "Baldurs Gate and Co"]]) expect(normalizeTitle(a)).toBe(normalizeTitle(b));
  });
  it("keeps non-Latin titles", () => expect(normalizeTitle("ゼルダの伝説")).not.toBe(""));
  it("never confuses a game with its sequel", () => {
    expect(titleSimilarity("portal", "portal 2")).toBe(0);
    expect(titleSimilarity("dark souls 2", "dark souls 3")).toBe(0);
    expect(titleSimilarity("hollow knight", "hollow knights")).toBeGreaterThan(0.7);
  });
  it("notices editions", () => expect(editionWords(normalizeTitle("Resident Evil 4 Remake"))).toEqual(["remake"]));
  it("recognises things that are not games", () => expect(["Hades Original Soundtrack", "Celeste Demo", "Rust Dedicated Server", "Demon's Souls", "Hades"].map(guessKind)).toEqual(["soundtrack", "demo", "server", "game", "game"]));
});

describe("time", () => {
  it("uses the local month, not UTC", () => {
    expect(monthKey(new Date("2026-06-30T23:30:00Z"), LONDON)).toBe("2026-07-01");
    expect(monthKey(new Date("2026-06-30T23:30:00Z"), "America/New_York")).toBe("2026-06-01");
  });
  it("has the right length for months in which the clocks change", () => {
    const hours = (m: string) => { const { start, end } = monthBounds(m, LONDON); return (end.getTime() - start.getTime()) / 3_600_000; };
    expect(hours("2026-03-01")).toBe(31 * 24 - 1);
    expect(hours("2026-10-01")).toBe(31 * 24 + 1);
  });
  it("counts the days left, today included, across a clock change", () => {
    expect(daysRemaining("2026-10-01", new Date("2026-10-24T22:00:00Z"), LONDON)).toBe(8);
    expect(daysRemaining("2026-10-01", new Date("2026-10-31T23:59:00Z"), LONDON)).toBe(1);
  });
  it("crosses years", () => { expect(addMonths("2026-12-01", 1)).toBe("2027-01-01"); expect(addMonths("2026-01-01", -1)).toBe("2025-12-01"); });
  it("reads form times in the user's timezone", () => {
    const d = fromLocalInput("2026-07-01T09:30", LONDON)!;
    expect(d.toISOString()).toBe("2026-07-01T08:30:00.000Z");
    expect(toLocalInput(d, LONDON)).toBe("2026-07-01T09:30");
    expect(fromLocalInput("nonsense", LONDON)).toBeNull();
  });
  it("shows leap day memories on 28 February in ordinary years only", () => {
    expect(anniversaryDays("2027-02-28")).toEqual(["02-28", "02-29"]);
    expect(anniversaryDays("2028-02-28")).toEqual(["02-28"]);
    expect(anniversaryDays("2028-02-29")).toEqual(["02-29"]);
  });
});

describe("colour", () => {
  it("stays readable whatever the artwork", () => {
    for (const hex of ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#3b0764", "#7a4a00", "rubbish"]) {
      const a = accessibleAccent(hex);
      expect(contrast(a.accent, SURFACES.raised)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(a.accent, a.ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(a.deep, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("falls back to grey for an image without colour", () => expect(accentFrom(new Uint8Array(300).fill(128), 3)).toBe("#a9b0b5"));
});

describe("journal documents", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("drops everything it does not know", () => {
    const doc = sanitizeDoc({ type: "doc", content: [
      { type: "script", content: [{ type: "text", text: "bad" }] }, { type: "screenshot", attrs: { id: "../../etc/passwd" } },
      { type: "paragraph", attrs: { onclick: "x", style: "y" }, content: [{ type: "text", text: "Hi", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "bold", attrs: { x: 1 } }, { type: "blink" }] }] },
      { type: "screenshot", attrs: { id, caption: "<b>View</b>", size: "huge" } },
    ] });
    expect(doc).toEqual({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi", marks: [{ type: "bold" }] }] }, { type: "screenshot", attrs: { id, caption: "<b>View</b>", size: "text" } }] });
  });
  it("survives hostile shapes", () => {
    let deep: unknown = { type: "paragraph" };
    for (let i = 0; i < 5000; i++) deep = { type: "blockquote", content: [deep] };
    expect(() => sanitizeDoc({ type: "doc", content: [deep] })).not.toThrow();
    for (const bad of [null, "x", [], { type: "paragraph" }, { type: "doc", content: "x" }]) expect(sanitizeDoc(bad).type).toBe("doc");
  });
  it("allows only ordinary links", () => {
    expect(["https://a.b", "mailto:a@b.c", "/journal"].every(isSafeLink)).toBe(true);
    expect(["javascript:alert(1)", " javascript:x", "data:text/html,x", "//evil.example", "vbscript:x"].some(isSafeLink)).toBe(false);
  });
  it("leaves spoilers out when asked, and finds the pictures used", () => {
    const doc = sanitizeDoc({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Open" }] }, { type: "spoiler", content: [{ type: "paragraph", content: [{ type: "text", text: "Secret" }] }] }, { type: "gallery", attrs: { ids: [id, "x"] } }] });
    expect(docText(doc)).toContain("Secret");
    expect(docText(doc, { spoilers: false })).not.toContain("Secret");
    expect(docRefs(doc).screenshots).toEqual([id]);
  });
  it("counts words in several languages", () => expect(countWords("It’s a well-made game. Schöne Grüße")).toBe(6));
});

describe("screenshots", () => {
  it("reads Steam app ids from either kind of path", () => {
    expect(appIdFromPath(String.raw`C:\Steam\userdata\1\760\remote\620\screenshots\a.jpg`)).toBe("620");
    expect(appIdFromPath("/watch/760/remote/570/screenshots/a.jpg")).toBe("570");
    expect(appIdFromPath("/watch/620/a.jpg")).toBeNull();
  });
  it("reads times from file names", () => {
    expect(dateFromName("20260714203015_1.jpg", LONDON)?.toISOString()).toBe("2026-07-14T19:30:15.000Z");
    expect(dateFromName("Hades 2026-01-31 20-30-15.png", LONDON)?.toISOString()).toBe("2026-01-31T20:30:15.000Z");
    expect(dateFromName("holiday.png", LONDON)).toBeNull();
    expect(dateFromName("20269999_1.jpg", LONDON)).toBeNull();
  });
  it("reads times from EXIF data", () => expect(dateFromExif(Buffer.from("xx2024:02:29 08:00:00\0"), LONDON)?.toISOString()).toBe("2024-02-29T08:00:00.000Z"));
});

describe("file import", () => {
  it("reads quoted CSV, with semicolons, tabs and Windows line ends", () => {
    expect(parseCsv('a,b\r\n"x, ""y""","line\nbreak"\r\n')).toEqual([["a", "b"], ['x, "y"', "line\nbreak"]]);
    expect(parseCsv("a;b\n1,5;2")[1]).toEqual(["1,5", "2"]);
    expect(parseCsv("a\tb\n1\t2")[1]).toEqual(["1", "2"]);
  });
  it("understands a spreadsheet of games", () => {
    const r = parseLibraryFile("Title,Platform,Hours,Genres,Release Date,Last Played\nHades,Switch,12.5,Action; Roguelike,2020-09-17,2024-01-02\nTunic,,,,2022,\n,PC,,,,", "manual");
    expect(r).toMatchObject({ format: "CSV", skipped: 1, complete: false });
    expect(r.items[0]).toMatchObject({ title: "Hades", platform: "Switch", playtimeMinutes: 750, metadata: { genres: ["Action", "Roguelike"], releaseYear: 2020, releaseDate: "2020-09-17" } });
    expect(r.items[1]).toMatchObject({ title: "Tunic", platform: "PC", playtimeMinutes: null, metadata: { releaseYear: 2022 } });
  });
  it("understands Legendary's list, with add-ons kept apart", () => {
    const r = parseLibraryFile(JSON.stringify([{ app_name: "Sugar", app_title: "Rocket League", metadata: { developer: "Psyonix", keyImages: [{ type: "DieselGameBoxTall", url: "https://cdn/x.jpg" }] }, dlcs: [{ app_name: "D1", app_title: "Pack" }] }]), "epic");
    expect(r).toMatchObject({ format: "Legendary", complete: true });
    expect(r.items.map((i) => [i.externalId, i.metadata?.kind, i.playtimeMinutes])).toEqual([["Sugar", "game", null], ["D1", "dlc", null]]);
  });
  it("understands Heroic's library", () => {
    const r = parseLibraryFile(JSON.stringify({ library: [{ app_name: "1207658691", title: "Unreal Tournament", art_square: "https://cdn/a.jpg", install: { is_dlc: false } }, { app_name: "gog-redist", title: "Redist" }] }), "gog");
    expect(r).toMatchObject({ format: "Heroic", skipped: 1 });
  });
  it("explains files it cannot use", () => {
    for (const bad of ["", "{broken", '{"a":1}', "just text", "a,b\n,"]) expect(() => parseLibraryFile(bad, "manual")).toThrow();
  });
});

describe("metadata mapping", () => {
  it("reads Steam's dates", () => {
    expect(parseSteamDate("10 May, 2016")).toEqual({ releaseYear: 2016, releaseDate: "2016-05-10" });
    expect(parseSteamDate("May 2016")).toEqual({ releaseYear: 2016 });
    expect(parseSteamDate("Coming soon")).toEqual({});
  });
  const g = (id: number, name: string, year: number, platform = "PC (Microsoft Windows)") => ({ id, name, first_release_date: Date.UTC(year, 5, 1) / 1000, platforms: [{ name: platform }] });
  it("maps an IGDB game", () => {
    expect(mapIgdbGame({ ...g(1, "Hades", 2020), game_type: { id: 0 }, game_modes: [{ name: "Single player" }], involved_companies: [{ developer: true, company: { name: "Supergiant Games", country: 840 } }] }, { hastily: 79_200 }))
      .toMatchObject({ igdbId: 1, kind: "game", releaseYear: 2020, singlePlayer: true, multiplayer: false, developers: ["Supergiant Games"], ttbMain: 1320 });
  });
  it("accepts only an unambiguous match", () => {
    const list = [g(1, "Doom", 1993), g(2, "Doom", 2016), g(3, "Doom II", 1994)];
    expect(confidentMatch(list, "DOOM", "PC", 2016)?.id).toBe(2);
    expect(confidentMatch(list, "DOOM", "PC", null)).toBeNull();
    expect(confidentMatch(list, "Quake", null, null)).toBeNull();
    // A port and a special edition under the same name do not make the game itself uncertain.
    expect(confidentMatch([{ ...g(4, "Okami", 2006), game_type: 0 }, { ...g(5, "Okami", 2006), game_type: 11 }, { ...g(6, "Okami", 2006), game_type: 0, version_parent: 4 }], "Okami", null, null)?.id).toBe(4);
  });
});

describe("rules", () => {
  it("accepts half points from 0 to 10", () => { expect([0, 7.5, 10].every(isRating)).toBe(true); expect([-0.5, 10.5, 7.3, NaN].some(isRating)).toBe(false); });
  it("waits longer after each failure, within reason", () => { expect(backoffMs(1)).toBe(30_000); expect(backoffMs(2)).toBe(60_000); expect(backoffMs(50)).toBe(6 * 3_600_000); });
});

describe("requests to other servers", () => {
  let server: http.Server, base = "";
  const seen: http.IncomingHttpHeaders[] = [];
  beforeAll(async () => {
    server = http.createServer((q, r) => {
      seen.push(q.headers);
      if (q.url === "/away") return r.writeHead(302, { location: base.replace("127.0.0.1", "localhost") + "/ok" }).end();
      if (q.url === "/loop") return r.writeHead(302, { location: "/loop" }).end();
      if (q.url === "/file") return r.writeHead(302, { location: "file:///etc/passwd" }).end();
      if (q.url === "/big") return r.end(Buffer.alloc(5000));
      if (q.url === "/busy") return r.writeHead(429, { "retry-after": "7" }).end();
      r.end(q.url === "/html" ? "<html>" : '{"ok":true}');
    }).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); });
  it("knows a private address when it sees one", () => {
    expect(["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.20.0.1", "169.254.169.254", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "fd00::1", "fe80::1", "0.0.0.0", "nonsense"].filter((a) => !isPrivateAddress(a))).toEqual([]);
    expect(["1.1.1.1", "2606:4700::1111"].filter(isPrivateAddress)).toEqual([]);
  });
  it("refuses the home network unless the user chose that server", async () => {
    for (const url of [`${base}/ok`, base.replace("127.0.0.1", "localhost"), "http://[::1]/", "http://0x7f.1/", "file:///etc/passwd", "http://user:pw@example.com/"]) await expect(fetchUrl(url)).rejects.toThrow(HttpError);
    expect(await fetchJson(`${base}/ok`, { allowPrivate: true })).toEqual({ ok: true });
  });
  it("does not follow a redirect to another private server, or out of the web", async () => {
    await expect(fetchUrl(`${base}/away`, { allowPrivate: true, headers: { authorization: "Bearer x" } })).rejects.toThrow(/private/);
    await expect(fetchUrl(`${base}/file`, { allowPrivate: true })).rejects.toThrow();
    await expect(fetchUrl(`${base}/loop`, { allowPrivate: true })).rejects.toThrow(/redirects/);
  });
  it("limits size, and passes on how long to wait", async () => {
    await expect(fetchUrl(`${base}/big`, { allowPrivate: true, maxBytes: 1000 })).rejects.toThrow(/too large/);
    await expect(fetchJson(`${base}/busy`, { allowPrivate: true })).rejects.toMatchObject({ status: 429, transient: true, retryAfterMs: 7000 });
    await expect(fetchJson(`${base}/html`, { allowPrivate: true })).rejects.toMatchObject({ transient: false });
  });
});

describe("a start that fails", () => {
  const failed = (code: string, message = "x") => Object.assign(new Error(message), { code });
  it("tells a late database from a wrong password and a folder without permission", () => {
    expect(explainStart(failed("ENOTFOUND")).title).toBe("Waiting for the database");
    expect(explainStart(new AggregateError([failed("ECONNREFUSED")])).title).toBe("Waiting for the database");
    expect(explainStart(failed("28P01")).title).toBe("The database refused the password");
    expect(explainStart(failed("EACCES")).title).toBe("A data folder cannot be written to");
    expect(explainStart(new Error("wrapped", { cause: failed("ECONNREFUSED") })).title).toBe("Waiting for the database");
  });
  it("never repeats what the error said, which may hold an address", () => {
    expect(JSON.stringify(explainStart(failed("XX000", "secret at postgresql://a:b@c")))).not.toContain("secret");
  });
});
