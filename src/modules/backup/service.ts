import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { desc, eq, sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { backupRuns } from "@/db/schema";
import { keyFingerprint } from "@/lib/crypto";
import { env } from "@/lib/env";
import { log } from "@/lib/log";

/**
 * A backup is a folder: database.dump, media/ and manifest.json, which lists every file with its SHA-256.
 * Originals never change once written, so unchanged media is hard-linked from the previous backup where the
 * file system allows it: each folder is complete on its own, but only new files take up space.
 */
export type Manifest = { format: 1; createdAt: string; keyFingerprint: string; includesMedia: boolean; counts: Record<string, number>; files: Record<string, { bytes: number; sha256: string }> };
const NAME = /^gamebound-\d{8}-\d{6}$/;

/** The password travels in the environment, never on the command line where other processes could read it. */
function pgEnv() {
  const url = new URL(env.databaseUrl);
  return { ...process.env, PGHOST: decodeURIComponent(url.searchParams.get("host") ?? url.hostname), PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1) };
}
function execute(command: string, args: string[], out?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: pgEnv() as NodeJS.ProcessEnv, stdio: ["ignore", out ? "pipe" : "ignore", "pipe"] });
    let errors = "";
    child.stderr!.on("data", (d) => { errors = (errors + d).slice(-4000); });
    const written = out ? pipeline(child.stdout!, createWriteStream(out, { mode: 0o600 })) : Promise.resolve();
    child.on("error", (e) => reject(new Error(`${command} could not be started: ${e.message}`)));
    child.on("close", (code) => (code === 0 ? written.then(resolve, reject) : reject(new Error(`${command} failed: ${errors.trim()}`))));
  });
}
export async function fileHash(file: string) {
  const h = createHash("sha256");
  await pipeline(createReadStream(file), h);
  return h.digest("hex");
}
async function* walk(root: string, base = ""): AsyncGenerator<string> {
  for (const e of await readdir(path.join(root, base), { withFileTypes: true }).catch(() => [])) {
    const rel = path.join(base, e.name);
    if (e.isDirectory()) yield* walk(root, rel);
    else if (e.isFile() && !e.name.endsWith(".tmp")) yield rel;
  }
}
const COUNTED = ["games", "game_ownership", "journal_entries", "screenshots", "monthly_challenges", "coin_transactions", "reviews", "completions"];
export async function tableCounts(run: (q: string) => Promise<{ rows: Record<string, unknown>[] }>) {
  const out: Record<string, number> = {};
  for (const t of COUNTED) out[t] = Number((await run(`select count(*)::int as n from ${t}`)).rows[0].n);
  return out;
}

export async function listBackups() {
  const names = (await readdir(env.backupDir).catch(() => [])).filter((n) => NAME.test(n)).sort().reverse();
  return names;
}
export const recentRuns = () => db.select().from(backupRuns).orderBy(desc(backupRuns.startedAt)).limit(20);

export async function createBackup(options: { trigger: "manual" | "scheduled"; includeMedia: boolean; keep: number; onStep?: () => Promise<unknown> }) {
  const taken = new Set(await readdir(env.backupDir).catch(() => [] as string[])), stamp = new Date();
  const label = () => `gamebound-${stamp.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}`;
  while (taken.has(label()) || taken.has(`${label()}.partial`)) stamp.setSeconds(stamp.getSeconds() + 1);
  const name = label();
  const final = path.join(env.backupDir, name), work = `${final}.partial`;
  const [run] = await db.insert(backupRuns).values({ name, trigger: options.trigger, status: "running" }).returning();
  try {
    await mkdir(work, { recursive: true });
    const files: Manifest["files"] = {};
    const counts = await tableCounts((q) => db.execute(sql.raw(q)));
    const dump = path.join(work, "database.dump");
    // The queue holds import payloads and nothing worth restoring, so its rows are left out.
    await execute("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--exclude-table-data=jobs", "--exclude-table-data=auth_sessions", "--exclude-table-data=rate_limits"], dump);
    files["database.dump"] = { bytes: (await stat(dump)).size, sha256: await fileHash(dump) };
    if (options.includeMedia) {
      const [previous] = await listBackups();
      const old = previous ? await readManifest(previous).catch(() => null) : null;
      let n = 0;
      for await (const rel of walk(env.mediaDir)) {
        const key = path.posix.join("media", rel.split(path.sep).join("/")), target = path.join(work, key), source = path.join(env.mediaDir, rel), size = (await stat(source)).size;
        await mkdir(path.dirname(target), { recursive: true });
        const known = old?.files[key];
        const linked = known?.bytes === size && (await link(path.join(env.backupDir, previous!, key), target).then(() => true, () => false));
        if (!linked) await copyFile(source, target);
        files[key] = { bytes: size, sha256: linked ? known!.sha256 : await fileHash(target) };
        if (++n % 200 === 0) await options.onStep?.();
      }
    }
    const manifest: Manifest = { format: 1, createdAt: new Date().toISOString(), keyFingerprint: keyFingerprint(), includesMedia: options.includeMedia, counts, files };
    await writeFile(path.join(work, "manifest.json"), JSON.stringify(manifest, null, 1), { mode: 0o600, flush: true });
    await rename(work, final);
    const bytes = Object.values(files).reduce((t, f) => t + f.bytes, 0);
    const problems = await verifyBackup(name, { deep: false });
    if (problems.length) throw new Error(problems[0]);
    await db.update(backupRuns).set({ status: "succeeded", bytes, verifiedAt: new Date(), finishedAt: new Date() }).where(eq(backupRuns.id, run.id));
    // Older backups are removed only after this one has been checked.
    for (const old of (await listBackups()).slice(options.keep)) await rm(path.join(env.backupDir, old), { recursive: true, force: true });
    return { name, bytes };
  } catch (e) {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
    log.error("Backup failed", e);
    await db.update(backupRuns).set({ status: "failed", error: (e as Error).message, finishedAt: new Date() }).where(eq(backupRuns.id, run.id));
    throw e;
  }
}

export async function readManifest(name: string): Promise<Manifest> {
  if (!NAME.test(name)) throw new Error("That is not the name of a backup.");
  const m = JSON.parse(await readFile(path.join(env.backupDir, name, "manifest.json"), "utf8")) as Manifest;
  if (m.format !== 1) throw new Error("This backup was made by a newer version.");
  for (const f of Object.keys(m.files)) if (path.isAbsolute(f) || f.split("/").includes("..")) throw new Error("The manifest contains an unsafe path.");
  return m;
}
/** Deep verification reads every byte. The quick form checks the dump and that each file is present and the right size. */
export async function verifyBackup(name: string, options: { deep: boolean }): Promise<string[]> {
  const problems: string[] = [], root = path.join(env.backupDir, name);
  const m = await readManifest(name);
  for (const [rel, f] of Object.entries(m.files)) {
    const size = await stat(path.join(root, rel)).then((s) => s.size, () => null);
    if (size === null) problems.push(`${rel} is missing.`);
    else if (size !== f.bytes) problems.push(`${rel} has the wrong size.`);
    else if ((options.deep || rel === "database.dump") && (await fileHash(path.join(root, rel))) !== f.sha256) problems.push(`${rel} is damaged.`);
  }
  if (!problems.length) await execute("pg_restore", ["--list", path.join(root, "database.dump")]).catch((e) => problems.push(`The database dump cannot be read: ${(e as Error).message}`));
  return problems;
}

/** Puts a verified backup back. The database part is a single transaction: it is replaced completely or not at all. */
export async function restoreBackup(name: string) {
  const problems = await verifyBackup(name, { deep: true });
  if (problems.length) throw new Error(`The backup failed its check, so nothing was changed.\n${problems.slice(0, 10).join("\n")}`);
  const m = await readManifest(name), root = path.join(env.backupDir, name);
  for (const rel of Object.keys(m.files).filter((f) => f.startsWith("media/"))) {
    const target = path.join(env.mediaDir, rel.slice(6));
    if ((await stat(target).then((s) => s.size, () => -1)) === m.files[rel].bytes) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(path.join(root, rel), target);
  }
  await execute("pg_restore", ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--single-transaction", "--exit-on-error", "--dbname", pgEnv().PGDATABASE, path.join(root, "database.dump")]);
  return { manifest: m, keyMatches: m.keyFingerprint === keyFingerprint() };
}

/* ───────── Portable export ───────── */

const EXPORTED = ["games", "game_ownership", "game_overrides", "tags", "game_tags", "own_genres", "game_own_genres", "collections", "collection_games", "playthroughs", "gaming_sessions", "playtime_snapshots", "playtime_adjustments", "achievements", "completions", "reviews",
  "monthly_challenges", "monthly_attempts", "monthly_shortlists", "monthly_themes", "theme_assignments", "coin_transactions", "journal_entries", "journal_entry_tags", "screenshots", "journal_screenshots", "award_categories", "award_nominations", "filter_presets"];
const VIA: Record<string, string> = {
  game_overrides: "game_id in (select id from games where user_id = $1)", game_own_genres: "genre_id in (select id from own_genres where user_id = $1)", game_tags: "tag_id in (select id from tags where user_id = $1)", collection_games: "collection_id in (select id from collections where user_id = $1)",
  monthly_shortlists: "challenge_id in (select id from monthly_challenges where user_id = $1)", journal_entry_tags: "entry_id in (select id from journal_entries where user_id = $1)", journal_screenshots: "entry_id in (select id from journal_entries where user_id = $1)",
};
/** Plain JSON, one array per table, written a page at a time so a large library does not have to fit in memory. */
export async function* exportJson(userId: string): AsyncGenerator<string> {
  yield `{"format":"gamebound-export","version":1,"exportedAt":${JSON.stringify(new Date().toISOString())}`;
  for (const table of EXPORTED) {
    yield `,\n${JSON.stringify(table)}:[`;
    let last = "(0,0)", first = true;
    for (;;) {
      const { rows } = await pool().query(`select ctid::text as _at, to_jsonb(t) - 'search' - 'raw' as row from ${table} t where ctid > $2::tid and ${VIA[table] ?? "user_id = $1"} order by ctid limit 500`, [userId, last]);
      if (!rows.length) break;
      yield (first ? "" : ",") + rows.map((r) => JSON.stringify(r.row)).join(",\n");
      first = false; last = rows.at(-1)._at;
    }
    yield "]";
  }
  yield "}\n";
}
