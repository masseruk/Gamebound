import { z } from "zod";
import { UserError } from "@/lib/errors";
import { fetchJson, HttpError } from "@/lib/http";
import type { LibraryItem } from "@/modules/library/importer";
import { CredentialError, type LibraryProvider, type ProviderContext } from "./types";

export type RommConfig = { url: string; username?: string | null; includePlatforms?: string[]; excludePlatforms?: string[]; version?: string | null };
export type RommSecrets = { token?: string; password?: string };
type Ctx = ProviderContext<RommConfig, RommSecrets>;

/** A client API token (rmm_…) needs RomM 4.x. HTTP Basic works on every version. */
export function rommHeaders({ config, secrets }: Ctx): Record<string, string> {
  if (secrets.token) return { authorization: `Bearer ${secrets.token}` };
  if (config.username && secrets.password) return { authorization: `Basic ${Buffer.from(`${config.username}:${secrets.password}`).toString("base64")}` };
  return {};
}

async function get(ctx: Ctx, path: string): Promise<unknown> {
  try {
    // Reads only. This adapter has no code path that writes to RomM.
    return await fetchJson(ctx.config.url.replace(/\/+$/, "") + path, { headers: rommHeaders(ctx), allowPrivate: true, timeoutMs: 60_000, maxBytes: 80 * 1024 * 1024 });
  } catch (e) {
    if (e instanceof HttpError && (e.status === 401 || e.status === 403)) throw new CredentialError("RomM refused the sign-in details. The token needs the roms.read and platforms.read scopes.");
    throw e;
  }
}

const maybe = <T extends z.ZodType>(s: T) => s.nullish().catch(null);
const names = maybe(z.array(z.string()));
const metadatum = maybe(z.object({ genres: names, franchises: names, companies: names, game_modes: names, first_release_date: maybe(z.coerce.number()) }));
/** Only id and platform_id are essential. RomM's response grows with each release, so everything else is optional. */
const romSchema = z.object({
  id: z.number(), platform_id: z.number(), name: maybe(z.string()), fs_name: maybe(z.string()), fs_name_no_tags: maybe(z.string()), summary: maybe(z.string()), igdb_id: maybe(z.number()),
  platform_display_name: maybe(z.string()), platform_name: maybe(z.string()), platform_slug: maybe(z.string()), url_cover: maybe(z.string()), path_cover_large: maybe(z.string()), path_cover_small: maybe(z.string()),
  regions: names, languages: names, revision: maybe(z.string()), metadatum, igdb_metadata: metadatum, merged_screenshots: names, missing_from_fs: maybe(z.boolean()),
  rom_user: maybe(z.object({ last_played: maybe(z.string()), status: maybe(z.string()) })),
});
const pageSchema = z.union([z.object({ items: z.array(z.unknown()), total: z.number().nullish() }), z.array(z.unknown()).transform((items) => ({ items, total: items.length }))]);
const platformSchema = z.array(z.object({ id: z.number(), name: z.string(), display_name: maybe(z.string()), custom_name: maybe(z.string()), slug: maybe(z.string()), rom_count: maybe(z.number()) }));

export async function rommPlatforms(ctx: Ctx) {
  const parsed = platformSchema.safeParse(await get(ctx, "/api/platforms"));
  if (!parsed.success) throw new HttpError("RomM's platform list was in an unexpected format.", 502);
  return parsed.data.map((p) => ({ id: p.id, name: platformName(p.custom_name || p.display_name || p.name), count: p.rom_count ?? 0 }));
}

const ALIASES: Record<string, string> = {
  "Super Nintendo Entertainment System": "Super Nintendo", "Super Nintendo Entertainment System (SNES)": "Super Nintendo", "Nintendo Entertainment System": "NES", "Nintendo Entertainment System (NES)": "NES",
  "Sega Mega Drive/Genesis": "Mega Drive", "PC (Microsoft Windows)": "PC", "Windows": "PC", "Sony Playstation": "PlayStation", "Sony Playstation 2": "PlayStation 2",
};
export const platformName = (name: string) => ALIASES[name] ?? name;

export const romm: LibraryProvider<RommConfig, RommSecrets> = {
  id: "romm",
  async test(ctx) {
    if (!/^https?:\/\//i.test(ctx.config.url)) throw new UserError("Enter the full address of RomM, starting with http:// or https://.");
    const beat = z.object({ SYSTEM: z.object({ VERSION: z.string() }).partial().optional() }).safeParse(await get(ctx, "/api/heartbeat"));
    const version = beat.success ? (beat.data.SYSTEM?.VERSION ?? null) : null;
    const list = await rommPlatforms(ctx);
    return { message: `Connected to RomM${version ? ` ${version}` : ""}. ${list.reduce((n, p) => n + p.count, 0)} ROMs on ${list.length} platforms.`, config: { ...ctx.config, url: ctx.config.url.replace(/\/+$/, ""), version } };
  },
  async fetchLibrary(ctx, onProgress) {
    const wanted = new Map((await rommPlatforms(ctx)).filter((p) =>
      (!ctx.config.includePlatforms?.length || ctx.config.includePlatforms.includes(p.name)) && !ctx.config.excludePlatforms?.includes(p.name)).map((p) => [p.id, p.name]));
    const items: LibraryItem[] = [];
    let skipped = 0, seen = 0;
    const limit = 250;
    for (let offset = 0; offset < 200_000; offset += limit) {
      const page = pageSchema.safeParse(await get(ctx, `/api/roms?${new URLSearchParams({ limit: String(limit), offset: String(offset), order_by: "id", order_dir: "asc" })}`));
      if (!page.success) throw new HttpError("RomM's game list was in an unexpected format. This version may not be supported.", 502);
      for (const raw of page.data.items) {
        const r = romSchema.safeParse(raw);
        if (!r.success) { skipped++; continue; }
        const rom = r.data, platform = wanted.get(rom.platform_id);
        if (!platform || rom.missing_from_fs) continue;
        items.push(toItem(rom, platform));
      }
      seen += page.data.items.length;
      await onProgress?.(seen, page.data.total ?? null);
      if (page.data.items.length < limit || (page.data.total != null && seen >= page.data.total)) break;
    }
    return { items, warnings: skipped ? [`${skipped} entries could not be read and were skipped.`] : [] };
  },
};

function toItem(rom: z.output<typeof romSchema>, platform: string): LibraryItem {
  const meta = rom.metadatum ?? rom.igdb_metadata;
  const stamp = meta?.first_release_date;
  // Seconds in some versions, milliseconds in others.
  const released = stamp ? new Date(Math.abs(stamp) > 1e11 ? stamp : stamp * 1000) : null;
  const modes = meta?.game_modes ?? [];
  const local = (path: string | null | undefined) => (path ? `romm:${path.startsWith("/") ? path.split("?")[0] : `/assets/romm/resources/${path.split("?")[0]}`}` : null);
  const played = rom.rom_user?.last_played ? new Date(rom.rom_user.last_played) : null;
  return {
    externalId: String(rom.id), title: rom.name || rom.fs_name_no_tags || rom.fs_name || `ROM ${rom.id}`, platform,
    // Owning a ROM says nothing about whether it was played, so playtime stays unknown.
    playtimeMinutes: null, lastPlayedAt: played && !Number.isNaN(played.getTime()) ? played : null,
    region: rom.regions?.join(", ") || null, revision: rom.revision || null,
    metadata: {
      kind: "game", description: rom.summary ?? undefined, igdbId: rom.igdb_id ?? undefined, genres: meta?.genres ?? undefined, franchises: meta?.franchises ?? undefined, platforms: [platform], modes,
      ...(modes.length ? { singlePlayer: modes.some((m) => /single/i.test(m)), multiplayer: modes.some((m) => /multi|co-?op|split|battle/i.test(m)) } : {}),
      ...(released && !Number.isNaN(released.getTime()) ? { releaseDate: released.toISOString().slice(0, 10), releaseYear: released.getUTCFullYear() } : {}),
      coverUrl: [local(rom.path_cover_large), rom.url_cover?.replace(/^\/\//, "https://"), local(rom.path_cover_small)].filter(Boolean).join("\n") || undefined,
      bannerUrl: local(rom.merged_screenshots?.[0]) ?? undefined,
    },
  };
}
