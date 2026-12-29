import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { watchedFolders, watchedPaths } from "@/db/schema";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { getPrefs } from "@/modules/settings/service";
import { ingest } from "./service";

const IMAGE = /\.(png|jpe?g|webp|avif)$/i;

/** Resolves links first, so a link inside the watch root cannot lead out of it. */
export async function resolveWatchPath(input: string) {
  const root = await realpath(env.watchRoot).catch(() => { throw new UserError(`The watch folder ${env.watchRoot} does not exist. Mount your screenshots there first.`); });
  const full = await realpath(path.resolve(root, input.replace(/^\/+/, "").startsWith(root.slice(1)) ? `/${input.replace(/^\/+/, "")}` : input.replace(/^\/+/, ""))).catch(() => { throw new UserError("That folder does not exist inside the container."); });
  if (full !== root && !full.startsWith(root + path.sep)) throw new UserError(`Only folders inside ${root} can be watched.`);
  if (!(await stat(full)).isDirectory()) throw new UserError("That is a file, not a folder.");
  return full;
}
export async function addFolder(userId: string, input: string) {
  const full = await resolveWatchPath(input);
  const [row] = await db.insert(watchedFolders).values({ userId, path: full }).onConflictDoNothing().returning();
  if (!row) throw new UserError("That folder is already being watched.");
  return row;
}
export const listFolders = (userId: string) => db.select().from(watchedFolders).where(eq(watchedFolders.userId, userId)).orderBy(watchedFolders.path);
export const removeFolder = (userId: string, id: string) => db.delete(watchedFolders).where(and(eq(watchedFolders.id, id), eq(watchedFolders.userId, userId)));
export const toggleFolder = (userId: string, id: string, enabled: boolean) => db.update(watchedFolders).set({ enabled }).where(and(eq(watchedFolders.id, id), eq(watchedFolders.userId, userId)));

/**
 * Adding a file changes its directory's modification time, so a directory whose time is unchanged is not
 * listed again. Its known subdirectories are still visited, because changes there do not show in the parent.
 */
export async function scanFolder(folderId: string, onStep?: () => Promise<unknown>) {
  const [folder] = await db.select().from(watchedFolders).where(eq(watchedFolders.id, folderId));
  if (!folder?.enabled) return { imported: 0, failed: 0 };
  const { timezone } = await getPrefs(folder.userId);
  const known = new Map((await db.select().from(watchedPaths).where(eq(watchedPaths.folderId, folderId))).map((p) => [p.path, p]));
  let imported = 0, failed = 0, listed = 0;
  const remember = (p: string, mtimeMs: number, isDir: boolean, error: string | null = null) =>
    db.insert(watchedPaths).values({ folderId, path: p, mtimeMs, isDir, error }).onConflictDoUpdate({ target: [watchedPaths.folderId, watchedPaths.path], set: { mtimeMs, error } });
  try {
    const root = await resolveWatchPath(folder.path);
    const queue = [root];
    while (queue.length) {
      const dir = queue.shift()!;
      const info = await stat(dir).catch(() => null);
      if (!info) continue;
      const mtime = Math.floor(info.mtimeMs), before = known.get(dir);
      const retry = [...known.values()].some((p) => !p.isDir && p.error === "retry" && path.dirname(p.path) === dir);
      if (before?.mtimeMs === mtime && !retry) {
        for (const p of known.values()) if (p.isDir && p.path !== dir && path.dirname(p.path) === dir) queue.push(p.path);
        continue;
      }
      listed++;
      let settled = true;
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (!entry.name.startsWith(".") && entry.name.toLowerCase() !== "thumbnails") queue.push(full); continue; }
        if (!entry.isFile() || !IMAGE.test(entry.name)) continue;
        const file = await stat(full).catch(() => null);
        if (!file || known.get(full)?.mtimeMs === Math.floor(file.mtimeMs) && known.get(full)?.error !== "retry") continue;
        // Very recent files may still be being copied. Come back for them.
        // (A date in the future is a wrong clock somewhere, not a file being written.)
        const age = Date.now() - file.mtimeMs;
        if (age >= 0 && age < 5_000) { settled = false; continue; }
        if (file.size > env.maxUploadBytes) { await remember(full, Math.floor(file.mtimeMs), false, "The file is too large."); failed++; continue; }
        try {
          const r = await ingest(folder.userId, { data: await readFile(full), filename: entry.name, source: "folder", tz: timezone, modifiedAt: file.mtime, sourcePath: full });
          if (!r.duplicate) imported++;
          await remember(full, Math.floor(file.mtimeMs), false);
        } catch (e) {
          failed++;
          // Unreadable images are not tried again until they change; anything else (a full disk, say) is.
          await remember(full, Math.floor(file.mtimeMs), false, e instanceof UserError ? e.message : "retry");
          if (!(e instanceof UserError)) settled = false;
        }
        if ((imported + failed) % 20 === 0) await onStep?.();
      }
      if (settled) await remember(dir, mtime, true);
    }
    const missing = [...known.values()].filter((p) => p.isDir && !p.path.startsWith(root)).map((p) => p.path);
    if (missing.length) await db.delete(watchedPaths).where(and(eq(watchedPaths.folderId, folderId), inArray(watchedPaths.path, missing)));
    await db.update(watchedFolders).set({ lastScanAt: new Date(), lastError: failed ? `${failed} ${failed === 1 ? "file" : "files"} could not be imported.` : null }).where(eq(watchedFolders.id, folderId));
  } catch (e) {
    await db.update(watchedFolders).set({ lastScanAt: new Date(), lastError: e instanceof UserError ? e.message : "The folder could not be read." }).where(eq(watchedFolders.id, folderId));
    if (!(e instanceof UserError)) throw e;
  }
  return { imported, failed, listed };
}
