import { access, constants, mkdir, statfs } from "node:fs/promises";
import { env } from "@/lib/env";

export type Place = { name: string; variable: string; path: string; about: string; ok: boolean; free: number | null };
/** Folders come from the container's configuration, so this reports on them rather than changing them. */
export async function storageStatus(): Promise<Place[]> {
  const places = [
    { name: "Media", variable: "MEDIA_DIR", path: env.mediaDir, about: "Original screenshots and artwork you add. Back this up.", make: true },
    { name: "Cache", variable: "CACHE_DIR", path: env.cacheDir, about: "Previews and downloaded artwork. Can be deleted at any time.", make: true },
    { name: "Configuration", variable: "CONFIG_DIR", path: env.configDir, about: "The key that protects your saved credentials.", make: true },
    { name: "Backups", variable: "BACKUP_DIR", path: env.backupDir, about: "Best kept on a different disk.", make: true },
    { name: "Watched screenshots", variable: "WATCH_ROOT", path: env.watchRoot, about: "Optional. Gamebound only reads from here.", make: false },
  ];
  return Promise.all(places.map(async ({ make, ...p }) => {
    try {
      if (make) await mkdir(p.path, { recursive: true });
      await access(p.path, make ? constants.R_OK | constants.W_OK : constants.R_OK);
      const s = await statfs(p.path);
      return { ...p, ok: true, free: s.bavail * s.bsize };
    } catch { return { ...p, ok: false, free: null }; }
  }));
}
