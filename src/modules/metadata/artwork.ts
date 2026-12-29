import { and, eq, isNull } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { artworkCache, games } from "@/db/schema";
import { sha256 } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { fetchUrl, HttpError } from "@/lib/http";
import { decryptJson } from "@/lib/crypto";
import { getAccount } from "@/modules/integrations/service";
import { rommHeaders, type RommConfig, type RommSecrets } from "@/modules/integrations/romm";
import { artCachePath, customArtPath, exists, inspectImage, resized, writeAtomic } from "@/modules/screenshots/storage";
import { accentFrom } from "@/lib/colour";
import { setOverrides } from "./service";

const RETRY_AFTER = 24 * 3_600_000;

async function download(userId: string, url: string): Promise<Buffer> {
  if (!url.startsWith("romm:")) {
    const r = await fetchUrl(url, { maxBytes: 25 * 1024 * 1024 });
    if (r.status !== 200) throw new HttpError(`Status ${r.status}`, r.status);
    return r.body;
  }
  const account = await getAccount(userId, "romm");
  if (!account) throw new HttpError("RomM is not connected.", 404);
  const ctx = { config: account.config as RommConfig, secrets: (account.secrets ? decryptJson<RommSecrets>(account.secrets) : {}) };
  // Joined to the configured server only, so stored paths cannot send the credentials elsewhere.
  const target = new URL(ctx.config.url + "/" + url.slice(5).replace(/^\/+/, ""));
  if (target.origin !== new URL(ctx.config.url).origin) throw new HttpError("Unexpected address", 400);
  const r = await fetchUrl(target.href, { headers: rommHeaders(ctx), allowPrivate: true, maxBytes: 25 * 1024 * 1024 });
  if (r.status !== 200) throw new HttpError(`Status ${r.status}`, r.status);
  return r.body;
}

const inFlight = new Map<string, Promise<string | null>>();
/** Returns the file holding this artwork, downloading it once. Failures are remembered for a day. */
function cached(userId: string, url: string): Promise<string | null> {
  const hash = sha256(url), file = artCachePath(hash);
  const running = inFlight.get(hash);
  if (running) return running;
  const work = (async () => {
    if (await exists(file)) return file;
    const [row] = await db.select().from(artworkCache).where(eq(artworkCache.urlHash, hash));
    if (row?.status === "error" && Date.now() - row.fetchedAt.getTime() < RETRY_AFTER) return null;
    try {
      const data = await download(userId, url);
      await inspectImage(data);
      await writeAtomic(file, data);
      await db.insert(artworkCache).values({ urlHash: hash, url, status: "ok" }).onConflictDoUpdate({ target: artworkCache.urlHash, set: { status: "ok", error: null, fetchedAt: new Date() } });
      return file;
    } catch (e) {
      await db.insert(artworkCache).values({ urlHash: hash, url, status: "error", error: (e as Error).message }).onConflictDoUpdate({ target: artworkCache.urlHash, set: { status: "error", error: (e as Error).message, fetchedAt: new Date() } });
      return null;
    }
  })().finally(() => inFlight.delete(hash));
  inFlight.set(hash, work);
  return work;
}

export async function gameArt(userId: string, gameId: string, kind: "cover" | "banner", width: number) {
  const [game] = await db.select({ coverUrl: games.coverUrl, bannerUrl: games.bannerUrl, accent: games.accent }).from(games).where(and(eq(games.id, gameId), eq(games.userId, userId)));
  if (!game) return null;
  for (const url of (kind === "cover" ? game.coverUrl : game.bannerUrl)?.split("\n") ?? []) {
    const custom = url.startsWith("custom:");
    const file = custom ? customArtPath(url.slice(7)) : await cached(userId, url);
    if (!file || (custom && !(await exists(file)))) continue;
    const data = await resized("art", sha256(url), file, width);
    if (!game.accent) await saveAccent(gameId, data).catch(() => undefined);
    return data;
  }
  return null;
}
async function saveAccent(gameId: string, image: Buffer) {
  const { data, info } = await sharp(image).resize(48, 48, { fit: "inside" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  await db.update(games).set({ accent: accentFrom(data, info.channels) }).where(and(eq(games.id, gameId), isNull(games.accent)));
}

/** Pictures the user supplies are originals, so they live with the media rather than in the cache. */
export async function setCustomArt(userId: string, gameId: string, kind: "cover" | "banner", data: Buffer) {
  await inspectImage(data);
  const webp = await sharp(data).rotate().resize(kind === "cover" ? 1000 : 2560, null, { withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
  const hash = sha256(webp);
  await writeAtomic(customArtPath(hash), webp);
  await setOverrides(userId, gameId, { [kind === "cover" ? "coverUrl" : "bannerUrl"]: `custom:${hash}` });
}
export async function setArtFromUrl(userId: string, gameId: string, kind: "cover" | "banner", url: string) {
  let data: Buffer;
  try {
    const r = await fetchUrl(url, { maxBytes: 25 * 1024 * 1024 });
    if (r.status !== 200) throw new HttpError(`The server answered with status ${r.status}.`, r.status);
    data = r.body;
  } catch (e) { throw new UserError(e instanceof HttpError ? e.message : "That address could not be read."); }
  await setCustomArt(userId, gameId, kind, data);
}
export async function remoteImage(userId: string, url: string, width: number) {
  const file = await cached(userId, url);
  return file ? resized("art", sha256(url), file, width) : null;
}
