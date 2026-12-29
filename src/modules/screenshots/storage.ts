import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";

sharp.cache(false);
sharp.concurrency(1);
export const MAX_PIXELS = 120_000_000;
const HASH = /^[0-9a-f]{64}$/;

/** Decodes at most two images at a time so a busy page cannot exhaust a small server's memory. */
let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => waiting.push(r));
  else active++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else active--; }
}

export async function writeAtomic(file: string, data: Buffer) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try { await writeFile(temp, data, { flush: true }); await rename(temp, file); } catch (e) { await rm(temp, { force: true }); throw e; }
}
export const exists = (file: string) => stat(file).then((s) => s.isFile(), () => false);

const FORMATS: Record<string, { extension: string; mime: string }> = {
  png: { extension: "png", mime: "image/png" }, jpeg: { extension: "jpg", mime: "image/jpeg" }, webp: { extension: "webp", mime: "image/webp" },
  gif: { extension: "gif", mime: "image/gif" }, heif: { extension: "avif", mime: "image/avif" },
};

/** Judges a file by decoding it, never by its name or claimed type. */
export async function inspectImage(data: Buffer) {
  if (data.length > env.maxUploadBytes) throw new UserError(`Images can be at most ${Math.round(env.maxUploadBytes / 1048576)} MB.`);
  try {
    return await slot(async () => {
      const image = sharp(data, { limitInputPixels: MAX_PIXELS, failOn: "error" });
      const m = await image.metadata();
      const format = FORMATS[m.format ?? ""];
      if (!format || (m.format === "heif" && m.compression !== "av1") || !m.width || !m.height) throw new Error("unsupported");
      await image.clone().resize(16, 16, { fit: "inside" }).raw().toBuffer();
      const turned = (m.orientation ?? 1) >= 5;
      return { ...format, width: turned ? m.height : m.width, height: turned ? m.width : m.height, exif: m.exif };
    });
  } catch {
    throw new UserError("That file is not an image Gamebound can read. PNG, JPEG, WebP, AVIF and GIF work.");
  }
}

function hashed(root: string, hash: string, suffix: string) {
  if (!HASH.test(hash)) throw new Error("Invalid hash");
  return path.join(root, hash.slice(0, 2), hash + suffix);
}
export const originalPath = (hash: string, extension: string) => hashed(path.join(env.mediaDir, "screenshots"), hash, `.${extension.replace(/[^a-z]/g, "")}`);
export const customArtPath = (hash: string) => hashed(path.join(env.mediaDir, "artwork"), hash, ".webp");
export const artCachePath = (hash: string) => hashed(path.join(env.cacheDir, "artwork"), hash, ".img");

export const WIDTHS = [160, 320, 480, 640, 960, 1280, 1920] as const;
export const snapWidth = (w: number) => WIDTHS.find((x) => x >= w) ?? WIDTHS[WIDTHS.length - 1];

/** A WebP copy at one of the fixed widths, made on first request and kept in the cache directory. */
export async function resized(kind: "shot" | "art", hash: string, source: string, width: number): Promise<Buffer> {
  const w = snapWidth(width);
  const file = hashed(path.join(env.cacheDir, "resized", kind), hash, `-${w}.webp`);
  try { return await readFile(file); } catch { /* not made yet */ }
  const data = await slot(() => sharp(source, { limitInputPixels: MAX_PIXELS }).rotate().resize(w, null, { withoutEnlargement: true }).webp({ quality: w <= 480 ? 76 : 84, effort: 3 }).toBuffer());
  await writeAtomic(file, data).catch(() => undefined); // A full or read-only cache must not stop the picture from showing.
  return data;
}
export { slot as withImageSlot };
