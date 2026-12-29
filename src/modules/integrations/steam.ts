import { z } from "zod";
import { fetchJson, HttpError, throttle } from "@/lib/http";
import { UserError } from "@/lib/errors";
import type { LibraryItem } from "@/modules/library/importer";
import type { GameMetadata } from "@/modules/metadata/types";
import { CredentialError, PrivacyError, type AchievementData, type LibraryProvider, type ProviderContext } from "./types";

const API = "https://api.steampowered.com";
const STORE = "https://store.steampowered.com";
type Config = { steamId: string; name?: string };
type Secrets = { apiKey: string };
type Ctx = ProviderContext<Config, Secrets>;

const apiGap = throttle(150);
/** The storefront endpoint is undocumented and allows roughly 200 requests every five minutes. */
const storeGap = throttle(1600);

async function call<T>(path: string, params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
  await apiGap();
  try {
    return schema.parse(await fetchJson(`${API}/${path}/?${new URLSearchParams({ format: "json", ...params })}`));
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) throw new CredentialError("Steam did not accept the API key.");
    if (error instanceof z.ZodError) throw new HttpError("Steam sent an answer in an unexpected format.", 502);
    throw error;
  }
}

const ownedSchema = z.object({ response: z.object({
  game_count: z.number().optional(),
  games: z.array(z.object({
    appid: z.number(), name: z.string().optional(), playtime_forever: z.number().default(0), playtime_2weeks: z.number().optional(),
    rtime_last_played: z.number().optional(), has_community_visible_stats: z.boolean().optional(),
  })).optional(),
}) });

/** Newer games keep their art at addresses only the store knows; the header is added when metadata is fetched. */
export const steamArt = (appId: string | number) => {
  const base = `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${appId}`;
  return { coverUrl: [`${base}/library_600x900_2x.jpg`, `${base}/library_600x900.jpg`].join("\n"), bannerUrl: `${base}/library_hero.jpg` };
};

async function resolveSteamId(input: string, apiKey: string) {
  const text = input.trim().replace(/\/+$/, "");
  const direct = /(?:^|profiles\/)(7656119\d{10})$/.exec(text)?.[1];
  if (direct) return direct;
  const vanity = /(?:^|\/id\/)([\w-]{2,64})$/.exec(text)?.[1];
  if (!vanity) throw new UserError("Enter a 17-digit SteamID, a custom profile name or a profile address.");
  const r = await call("ISteamUser/ResolveVanityURL/v1", { key: apiKey, vanityurl: vanity }, z.object({ response: z.object({ success: z.number(), steamid: z.string().optional() }) }));
  if (r.response.success !== 1 || !r.response.steamid) throw new UserError(`Steam has no profile called "${vanity}".`);
  return r.response.steamid;
}

export const steam: LibraryProvider<Config, Secrets> & { fetchStoreMetadata: typeof fetchStoreMetadata } = {
  id: "steam",
  async test({ config, secrets }) {
    const steamId = await resolveSteamId(config.steamId, secrets.apiKey);
    const player = await call("ISteamUser/GetPlayerSummaries/v2", { key: secrets.apiKey, steamids: steamId },
      z.object({ response: z.object({ players: z.array(z.object({ personaname: z.string() })) }) }))
      .catch((e) => { if (e instanceof HttpError && e.status === 403) throw new CredentialError("Steam did not accept the API key."); throw e; });
    const name = player.response.players[0]?.personaname;
    if (!name) throw new UserError("Steam has no profile with that ID.");
    const { items, warnings } = await this.fetchLibrary({ config: { steamId }, secrets });
    return { message: [`Connected to ${name}. ${items.length} games found.`, ...warnings].join(" "), config: { steamId, name } };
  },

  async fetchLibrary({ config, secrets }: Ctx) {
    const r = await call("IPlayerService/GetOwnedGames/v1", { key: secrets.apiKey, steamid: config.steamId, include_appinfo: "1", include_played_free_games: "1" }, ownedSchema)
      .catch((e) => { if (e instanceof HttpError && e.status === 403) throw new CredentialError("Steam did not accept the API key."); throw e; });
    if (!r.response.games) {
      if (r.response.game_count === 0) return { items: [], warnings: ["Steam reports no games on this account."] };
      throw new PrivacyError("Steam is hiding this library. In Steam, open Profile > Edit Profile > Privacy Settings and set Game details to Public.");
    }
    const list = r.response.games;
    // With "always keep my total playtime private" on, Steam reports zero for everything rather than an error.
    const hidden = list.length >= 10 && list.every((g) => g.playtime_forever === 0 && !g.rtime_last_played);
    const items = list.map((g): LibraryItem => ({
      externalId: String(g.appid), title: g.name ?? `Steam app ${g.appid}`, platform: "PC",
      playtimeMinutes: hidden ? null : g.playtime_forever, recentMinutes: hidden ? null : (g.playtime_2weeks ?? 0),
      // Steam uses the start of 1970 for "never", and one day after it for dates it did not record.
      lastPlayedAt: g.rtime_last_played && g.rtime_last_played > 86_400 * 2 ? new Date(g.rtime_last_played * 1000) : null,
      hasAchievements: g.has_community_visible_stats ?? null, metadata: steamArt(g.appid),
    }));
    return { items, warnings: hidden ? ["Steam reports no playtime at all, which usually means total playtime is private. Play history is treated as unknown."] : [] };
  },

  async fetchAchievements({ config, secrets }: Ctx, appid: string): Promise<AchievementData[] | null> {
    const params = { key: secrets.apiKey, appid, l: "english" };
    let player;
    try {
      player = await call("ISteamUserStats/GetPlayerAchievements/v1", { ...params, steamid: config.steamId },
        z.object({ playerstats: z.object({ success: z.boolean(), achievements: z.array(z.object({ apiname: z.string(), achieved: z.number(), unlocktime: z.number().default(0) })).optional() }) }));
    } catch (e) {
      if (e instanceof HttpError && e.status === 400) return null; // The app has no stats.
      if (e instanceof HttpError && e.status === 403) throw new PrivacyError("Steam is hiding achievements. Set Game details to Public in Steam's privacy settings.");
      throw e;
    }
    if (!player.playerstats.achievements?.length) return null;
    const schema = await call("ISteamUserStats/GetSchemaForGame/v2", params, z.object({ game: z.object({ availableGameStats: z.object({
      achievements: z.array(z.object({ name: z.string(), displayName: z.string().optional(), description: z.string().optional(), icon: z.string().optional(), icongray: z.string().optional(), hidden: z.number().optional() })).optional(),
    }).optional() }) }));
    // Rarity is a nicety. Losing it must not lose the achievements.
    const rarity = await call("ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2", { gameid: appid },
      z.object({ achievementpercentages: z.object({ achievements: z.array(z.object({ name: z.string(), percent: z.coerce.number() })) }) })).catch(() => null);
    const percent = new Map(rarity?.achievementpercentages.achievements.map((a) => [a.name, a.percent]));
    const state = new Map(player.playerstats.achievements.map((a) => [a.apiname, a]));
    return (schema.game.availableGameStats?.achievements ?? []).map((a) => {
      const s = state.get(a.name);
      return {
        apiName: a.name, name: a.displayName || a.name, description: a.description || null, iconUrl: a.icon || null, iconLockedUrl: a.icongray || null, hidden: a.hidden === 1,
        globalPercent: percent.get(a.name) ?? null, unlocked: s?.achieved === 1, unlockedAt: s?.achieved === 1 && s.unlocktime > 0 ? new Date(s.unlocktime * 1000) : null,
      };
    });
  },
  fetchStoreMetadata,
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "10 May, 2016", "May 10, 2016", "May 2016" or "2016". */
export function parseSteamDate(text: string): { releaseDate?: string; releaseYear?: number } {
  const year = /\b(19|20)\d{2}\b/.exec(text)?.[0];
  if (!year) return {};
  const month = MONTHS.findIndex((m) => text.toLowerCase().includes(m));
  const day = /\b(\d{1,2})\b(?!\d)/.exec(text.replace(year, ""))?.[1];
  if (month < 0 || !day) return { releaseYear: Number(year) };
  return { releaseYear: Number(year), releaseDate: `${year}-${String(month + 1).padStart(2, "0")}-${day.padStart(2, "0")}` };
}

const detailsSchema = z.record(z.string(), z.object({ success: z.boolean(), data: z.object({
  type: z.string(), name: z.string(), short_description: z.string().optional(), developers: z.array(z.string()).optional(), publishers: z.array(z.string()).optional(),
  genres: z.array(z.object({ description: z.string() })).optional(), categories: z.array(z.object({ id: z.number(), description: z.string() })).optional(),
  release_date: z.object({ coming_soon: z.boolean(), date: z.string() }).optional(), header_image: z.string().optional(),
}).optional() }));
const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&nbsp;": " " };
const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => entities[e]).replace(/\s+/g, " ").trim();
/** Steam lists business categories among its genres. */
const NOT_GENRES = new Set(["Free To Play", "Free to Play", "Early Access"]);
const SOFTWARE = new Set(["Utilities", "Design & Illustration", "Animation & Modeling", "Video Production", "Audio Production", "Software Training", "Photo Editing", "Web Publishing", "Game Development", "Accounting"]);

async function fetchStoreMetadata(appId: string): Promise<GameMetadata | null> {
  await storeGap();
  const result = detailsSchema.safeParse(await fetchJson(`${STORE}/api/appdetails?appids=${encodeURIComponent(appId)}&l=english&cc=gb`));
  const d = result.success ? result.data[appId]?.data : undefined;
  if (!d) return null;
  const genres = d.genres?.map((g) => g.description) ?? [];
  const has = new Set(d.categories?.map((c) => c.id));
  const single = has.has(2), multi = [1, 9, 20, 24, 27, 36, 37, 38, 39, 47, 48, 49].some((c) => has.has(c));
  const kind = d.type === "game" ? (genres.length && genres.every((g) => SOFTWARE.has(g)) ? "application" : undefined)
    : d.type === "dlc" ? "dlc" : d.type === "demo" ? "demo" : d.type === "music" ? "soundtrack" : d.type === "application" || d.type === "tool" ? "application" : "other";
  const art = steamArt(appId);
  return {
    title: d.name, kind, description: d.short_description ? plain(d.short_description) : undefined, developers: d.developers, publishers: d.publishers,
    genres: genres.filter((g) => !NOT_GENRES.has(g)), ...(d.categories ? { singlePlayer: single, multiplayer: multi } : {}),
    modes: [single && "Single player", multi && "Multiplayer", (has.has(9) || has.has(38)) && "Co-operative"].filter((x): x is string => !!x),
    ...(d.release_date && !d.release_date.coming_soon ? parseSteamDate(d.release_date.date) : {}),
    coverUrl: art.coverUrl, bannerUrl: [art.bannerUrl, d.header_image].filter(Boolean).join("\n"),
  };
}
