import path from "node:path";

const dataDir = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR ?? "./data");
const dir = (name: string, fallback: string) => path.resolve(/*turbopackIgnore: true*/ process.env[name] || path.join(dataDir, fallback));

/** Read lazily so tests and the CLI can set variables first. */
export const env = {
  get databaseUrl() {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");
    return url;
  },
  get baseUrl() {
    return (process.env.BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
  },
  /** Original screenshots and artwork the user uploaded. Irreplaceable. */
  mediaDir: dir("MEDIA_DIR", "media"),
  /** Thumbnails and downloaded artwork. Safe to delete at any time. */
  cacheDir: dir("CACHE_DIR", "cache"),
  /** The encryption key and Web Push keys. */
  configDir: dir("CONFIG_DIR", "config"),
  backupDir: dir("BACKUP_DIR", "backups"),
  /** Only folders below this path may be watched for screenshots. */
  watchRoot: path.resolve(/*turbopackIgnore: true*/ process.env.WATCH_ROOT || path.join(dataDir, "watch")),
  maxUploadBytes: Math.max(1, Number(process.env.MAX_UPLOAD_MB || 50)) * 1024 * 1024,
  workerConcurrency: Math.min(8, Math.max(1, Number(process.env.WORKER_CONCURRENCY || 2))),
};
