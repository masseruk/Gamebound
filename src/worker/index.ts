import { readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { closeDb } from "@/db";
import { untilReady } from "@/db/ready";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { enqueue, recoverJobs } from "@/modules/jobs/service";
import { usersWithUncheckedGames } from "@/modules/metadata/service";
import { workOnce } from "./handlers";
import { tick, unfinishedBackups } from "./tick";

let stopping = false;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function lane() {
  while (!stopping) {
    try { if (!(await workOnce())) await wait(2000); } catch (e) { log.error("The job queue could not be read", e); await wait(10_000); }
  }
}
async function clock() {
  while (!stopping) {
    // The container's health check looks at how old this file is.
    await writeFile("/tmp/worker-alive", "").catch(() => undefined);
    try { await tick(); } catch (e) { log.error("The scheduler hit a problem", e); }
    for (let i = 0; i < 60 && !stopping; i++) await wait(1000);
  }
}
async function main() {
  await untilReady();
  await recoverJobs();
  for (const userId of await usersWithUncheckedGames()) await enqueue("enrich_metadata", { userId }, { uniqueKey: `enrich:${userId}` });
  await unfinishedBackups();
  for (const n of await readdir(env.backupDir).catch(() => [])) if (/^gamebound-[\d-]+\.partial$/.test(n)) await rm(path.join(env.backupDir, n), { recursive: true, force: true });
  log.info("Worker started", { lanes: env.workerConcurrency });
  const work = Promise.all([clock(), ...Array.from({ length: env.workerConcurrency }, lane)]);
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => {
    stopping = true;
    // Unfinished work goes back in the queue at the next start.
    void Promise.race([work, wait(8000)]).then(closeDb).finally(() => process.exit(0));
  });
  await work;
}
main().catch((e) => { log.error("The worker could not start", e); process.exit(1); });
