import { UserError } from "@/lib/errors";
import type { Storefront } from "@/db/schema";
import { guessKind, normalizeTitle } from "@/modules/library/normalize";
import type { LibraryItem } from "@/modules/library/importer";
import { parseSteamDate } from "./steam";

export type ParsedImport = { items: LibraryItem[]; format: string; skipped: number; complete: boolean };
type Row = Record<string, unknown>;

/** RFC 4180, with quoted fields, and either commas, semicolons or tabs. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const first = clean.slice(0, clean.indexOf("\n") + 1 || undefined);
  const sep = ["\t", ";", ","].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && clean[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const s = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const https = (v: unknown) => (/^https?:\/\//.test(s(v)) ? s(v) : undefined);
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});

/** `legendary list --json`: app_name, app_title and Epic's own catalogue metadata. */
function legendary(game: Row, dlc: boolean): LibraryItem | null {
  const id = s(game.app_name), title = s(game.app_title);
  if (!id || !title) return null;
  const m = obj(game.metadata);
  const images = (Array.isArray(m.keyImages) ? m.keyImages : []).map(obj);
  const art = (type: string) => https(images.find((i) => i.type === type)?.url);
  return {
    externalId: id, title, platform: "PC", playtimeMinutes: null,
    metadata: {
      kind: dlc || m.mainGameItem ? "dlc" : guessKind(title), description: s(m.description) && s(m.description) !== title ? s(m.description) : undefined,
      developers: s(m.developer) ? [s(m.developer)] : undefined, coverUrl: art("DieselGameBoxTall"), bannerUrl: art("DieselGameBox"),
    },
  };
}
/** Heroic's library cache: app_name, title, art_cover, art_square, developer and extra.about. */
function heroic(game: Row): LibraryItem | null {
  const id = s(game.app_name), title = s(game.title);
  if (!id || !title || id === "gog-redist") return null;
  const about = obj(obj(game.extra).about), install = obj(game.install);
  return {
    externalId: id, title, platform: "PC", playtimeMinutes: null,
    metadata: {
      kind: install.is_dlc === true ? "dlc" : guessKind(title), description: s(about.description) || s(about.shortDescription) || undefined, developers: s(game.developer) ? [s(game.developer)] : undefined,
      coverUrl: https(game.art_square), bannerUrl: https(game.art_background) ?? https(game.art_cover),
    },
  };
}

const COLUMNS: Record<string, string[]> = {
  title: ["title", "name", "game", "app title", "game title"], id: ["id", "app name", "appid", "app id", "external id", "game id", "product id", "releasekey"], platform: ["platform", "platforms", "system", "console"],
  playtime: ["playtime minutes", "playtime", "playtime mins", "minutes played", "gameminutes"], hours: ["hours", "playtime hours", "hours played"], lastPlayed: ["last played", "last activity", "lastplayed"],
  released: ["release date", "released", "releasedate", "year", "release year"], genres: ["genres", "genre"], developer: ["developer", "developers"], publisher: ["publisher", "publishers"], description: ["description", "summary"],
  dlc: ["is dlc", "dlc"], length: ["main story hours", "time to beat", "length hours"], cover: ["cover", "cover url", "verticalcover"],
};
function generic(row: Row): LibraryItem | null {
  const keys = new Map(Object.keys(row).map((k) => [k.toLowerCase().replace(/[_-]+/g, " ").replace(/[()]/g, "").trim(), k]));
  const get = (field: string) => { for (const c of COLUMNS[field]) if (keys.has(c)) return row[keys.get(c)!]; return undefined; };
  const list = (v: unknown) => (Array.isArray(v) ? v.map(s) : s(v).split(/[,;|]/)).map((x) => x.trim()).filter(Boolean);
  const title = s(get("title"));
  if (!title) return null;
  const number = (v: unknown) => { const n = Number(s(v)); return s(v) !== "" && Number.isFinite(n) && n >= 0 ? n : null; };
  const hours = number(get("hours")), minutes = number(get("playtime")), length = number(get("length"));
  const played = s(get("lastPlayed")) ? new Date(s(get("lastPlayed"))) : null;
  const released = s(get("released")), iso = /^\d{4}-\d{2}-\d{2}/.exec(released)?.[0];
  const platform = list(get("platform"))[0] || "PC";
  return {
    externalId: s(get("id")) || `title:${normalizeTitle(title)}:${platform.toLowerCase()}`, title, platform,
    playtimeMinutes: minutes !== null ? Math.round(minutes) : hours !== null ? Math.round(hours * 60) : null, lastPlayedAt: played && !Number.isNaN(played.getTime()) ? played : null,
    metadata: {
      kind: /^(true|yes|1)$/i.test(s(get("dlc"))) ? "dlc" : guessKind(title), genres: list(get("genres")), developers: list(get("developer")), publishers: list(get("publisher")), description: s(get("description")) || undefined,
      ttbMain: length ? Math.round(length * 60) : undefined, coverUrl: https(get("cover")), ...(iso ? { releaseDate: iso, releaseYear: Number(iso.slice(0, 4)) } : released ? parseSteamDate(released) : {}),
    },
  };
}

/** Recognises the format by its shape rather than by its file name. */
export function parseLibraryFile(text: string, storefront: Storefront): ParsedImport {
  const done = (format: string, parsed: (LibraryItem | null)[], complete: boolean): ParsedImport => {
    const items = parsed.filter((i): i is LibraryItem => !!i);
    if (!items.length) throw new UserError("No games were found in that file. See the import guide for the formats that work.");
    if (items.length > 50_000) throw new UserError("That file has more than 50,000 entries.");
    return { items, format, skipped: parsed.length - items.length, complete };
  };
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let data: unknown;
    try { data = JSON.parse(trimmed); } catch { throw new UserError("That file looks like JSON but is damaged or incomplete."); }
    const list = (Array.isArray(data) ? data : ["library", "games", "items"].map((k) => obj(data)[k]).find(Array.isArray)) as unknown[] | undefined;
    if (!list) throw new UserError("That JSON file does not contain a list of games.");
    const rows = list.map(obj), sample = rows.find((r) => Object.keys(r).length) ?? {};
    if ("app_title" in sample) {
      return done("Legendary", rows.flatMap((g) => [legendary(g, false), ...(Array.isArray(g.dlcs) ? g.dlcs.map((d) => legendary(obj(d), true)) : [])]), storefront === "epic");
    }
    if ("app_name" in sample && "title" in sample) return done("Heroic", rows.map(heroic), storefront !== "manual");
    return done("JSON", rows.map(generic), false);
  }
  const [header, ...body] = parseCsv(trimmed);
  if (!header || !body.length) throw new UserError("That file is empty, or is not CSV or JSON.");
  return done("CSV", body.map((r) => generic(Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])))), false);
}
