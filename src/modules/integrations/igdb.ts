import { z } from "zod";
import { fetchJson, fetchUrl, HttpError, throttle } from "@/lib/http";
import { normalizeTitle } from "@/modules/library/normalize";
import type { GameMetadata } from "@/modules/metadata/types";
import { COUNTRY_BY_CODE } from "./countries";
import { CredentialError } from "./types";

export type IgdbCredentials = { clientId: string; clientSecret: string };
/** IGDB allows four requests a second. */
const gap = throttle(280);
/** external_game_sources ids, from IGDB's published list. */
export const IGDB_SOURCE = { steam: 1, gog: 5, epic: 26 } as const;

let cached: { id: string; token: string; expires: number } | null = null;
async function token(c: IgdbCredentials, fresh = false) {
  if (!fresh && cached?.id === c.clientId && cached.expires > Date.now()) return cached.token;
  const r = await fetchUrl("https://id.twitch.tv/oauth2/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, grant_type: "client_credentials" }).toString(),
  });
  if (r.status === 400 || r.status === 401 || r.status === 403) throw new CredentialError("Twitch did not accept the IGDB client ID and secret.");
  if (r.status >= 400) throw new HttpError(`Twitch answered with status ${r.status}.`, r.status);
  const body = z.object({ access_token: z.string(), expires_in: z.number() }).parse(JSON.parse(r.body.toString("utf8")));
  cached = { id: c.clientId, token: body.access_token, expires: Date.now() + (body.expires_in - 300) * 1000 };
  return cached.token;
}

async function query(c: IgdbCredentials, endpoint: string, body: string, retried = false): Promise<unknown> {
  const bearer = await token(c, retried);
  await gap();
  try {
    return await fetchJson(`https://api.igdb.com/v4/${endpoint}`, { method: "POST", headers: { "client-id": c.clientId, authorization: `Bearer ${bearer}`, "content-type": "text/plain" }, body });
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) {
      if (!retried) return query(c, endpoint, body, true);
      throw new CredentialError("IGDB did not accept the access token.");
    }
    throw e;
  }
}

const named = z.array(z.object({ name: z.string() })).optional();
const image = z.object({ image_id: z.string() });
const gameSchema = z.object({
  id: z.number(), name: z.string(), summary: z.string().optional(), first_release_date: z.number().optional(), genres: named, themes: named, game_modes: named, platforms: named, franchises: named, collections: named,
  version_parent: z.number().optional(), parent_game: z.number().optional(),
  game_type: z.union([z.number(), z.object({ id: z.number() })]).optional(),
  involved_companies: z.array(z.object({ developer: z.boolean().optional(), publisher: z.boolean().optional(), company: z.object({ name: z.string(), country: z.number().optional() }) })).optional(),
  cover: image.optional(), artworks: z.array(image).optional(), screenshots: z.array(image).optional(),
});
const timeSchema = z.object({ game_id: z.number(), hastily: z.number().optional(), normally: z.number().optional(), completely: z.number().optional() });
export type IgdbGame = z.infer<typeof gameSchema>;
const FIELDS = "fields name,summary,first_release_date,genres.name,themes.name,game_modes.name,platforms.name,franchises.name,collections.name,game_type,version_parent,parent_game,involved_companies.developer,involved_companies.publisher,involved_companies.company.name,involved_companies.company.country,cover.image_id,artworks.image_id,screenshots.image_id;";
const img = (id: string, size: string) => `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.jpg`;
const typeOf = (g: IgdbGame) => (typeof g.game_type === "object" ? g.game_type.id : g.game_type);
/** The game this is another edition, remaster (9) or port (11) of. It takes as long to finish. */
const sameGame = (g: IgdbGame) => g.version_parent ?? ([9, 11].includes(typeOf(g) ?? 0) ? g.parent_game : undefined);
/** Same numbering as IGDB's original category list: 0 is a main game. */
const KIND: Record<number, GameMetadata["kind"]> = { 1: "dlc", 2: "dlc", 5: "other", 13: "dlc", 14: "other" };

export function mapIgdbGame(g: IgdbGame, time?: { hastily?: number; normally?: number; completely?: number }): GameMetadata {
  const modes = g.game_modes?.map((m) => m.name) ?? [];
  const devs = g.involved_companies?.filter((c) => c.developer) ?? [];
  const date = g.first_release_date === undefined ? null : new Date(g.first_release_date * 1000);
  const mins = (seconds?: number) => (seconds ? Math.round(seconds / 60) : undefined);
  const type = typeOf(g);
  return {
    igdbId: g.id, title: g.name, description: g.summary, kind: type === undefined ? undefined : (KIND[type] ?? "game"),
    genres: g.genres?.map((x) => x.name), themes: g.themes?.map((x) => x.name), modes, platforms: g.platforms?.map((x) => x.name),
    franchises: [...new Set([...(g.franchises ?? []), ...(g.collections ?? [])].map((x) => x.name))],
    developers: devs.map((c) => c.company.name), publishers: g.involved_companies?.filter((c) => c.publisher).map((c) => c.company.name),
    countries: [...new Set(devs.map((c) => COUNTRY_BY_CODE[c.company.country ?? 0]).filter((x): x is string => !!x))],
    ...(modes.length ? { singlePlayer: modes.includes("Single player"), multiplayer: modes.some((m) => m !== "Single player") } : {}),
    ...(date ? { releaseDate: date.toISOString().slice(0, 10), releaseYear: date.getUTCFullYear() } : {}),
    ttbMain: mins(time?.hastily), ttbExtra: mins(time?.normally), ttbComplete: mins(time?.completely),
    coverUrl: g.cover ? img(g.cover.image_id, "cover_big_2x") : undefined,
    bannerUrl: g.artworks?.[0] || g.screenshots?.[0] ? img((g.artworks?.[0] ?? g.screenshots![0]).image_id, "1080p") : undefined,
  };
}

const literal = (s: string) => `"${s.replace(/[\\"]/g, " ").slice(0, 200)}"`;

export const igdb = {
  async test(c: IgdbCredentials) {
    await query(c, "games", "fields name; limit 1;");
    return "Connected to IGDB.";
  },
  /** Store ids to IGDB ids: an exact, reliable match. Up to 500 at a time. */
  async byExternalIds(c: IgdbCredentials, store: keyof typeof IGDB_SOURCE, ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = z.array(z.object({ uid: z.string(), game: z.number() })).parse(await query(c, "external_games",
      `fields uid,game; where external_game_source = ${IGDB_SOURCE[store]} & uid = (${ids.map(literal).join(",")}); limit 500;`));
    return new Map(rows.map((r) => [r.uid, r.game]));
  },
  async games(c: IgdbCredentials, ids: number[]): Promise<Map<number, GameMetadata>> {
    if (!ids.length) return new Map();
    const list = ids.join(",");
    const games = z.array(gameSchema).parse(await query(c, "games", `${FIELDS} where id = (${list}); limit 500;`));
    // A failure here is passed on, so that the job tries again. Otherwise these games would have no length until their next check, months later.
    const wanted = [...new Set(games.flatMap((g) => [g.id, sameGame(g) ?? g.id]))], time = new Map<number, z.infer<typeof timeSchema>>();
    for (let i = 0; i < wanted.length; i += 500) {
      const rows = z.array(timeSchema).parse(await query(c, "game_time_to_beats", `fields game_id,hastily,normally,completely; where game_id = (${wanted.slice(i, i + 500).join(",")}); limit 500;`));
      for (const t of rows) if (t.hastily || t.normally || t.completely) time.set(t.game_id, t);
    }
    return new Map(games.map((g) => [g.id, mapIgdbGame(g, time.get(g.id) ?? time.get(sameGame(g) ?? -1))]));
  },
  async search(c: IgdbCredentials, title: string, limit = 10): Promise<IgdbGame[]> {
    return z.array(gameSchema).parse(await query(c, "games", `search ${literal(title)}; ${FIELDS} limit ${limit};`));
  },
};

/** Accepts a title search result only when exactly one main game carries the same name (and platform, if known). */
export function confidentMatch(results: IgdbGame[], title: string, platform: string | null, year: number | null): IgdbGame | null {
  const wanted = normalizeTitle(title);
  let same = results.filter((g) => normalizeTitle(g.name) === wanted);
  const yearOf = (g: IgdbGame) => (g.first_release_date === undefined ? null : new Date(g.first_release_date * 1000).getUTCFullYear());
  if (year) same = same.filter((g) => yearOf(g) === null || Math.abs(yearOf(g)! - year) <= 1);
  if (platform) {
    const p = platform.toLowerCase();
    const on = same.filter((g) => g.platforms?.some((x) => (p === "pc" ? /^pc|windows|dos/i.test(x.name) : x.name.toLowerCase().includes(p))));
    if (on.length) same = on;
  }
  // A port, bundle or mod often shares the name of the game itself.
  if (same.length > 1) { const main = same.filter((g) => (typeOf(g) ?? 0) === 0 && !g.version_parent); if (main.length) same = main; }
  return same.length === 1 ? same[0] : null;
}
