import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, type Q } from "@/db";
import { jobs } from "@/db/schema";

export type JobType =
  | "sync_library" | "sync_progress" | "enrich_metadata" | "find_duplicates" | "deliver_notification" | "scan_folder" | "backup" | "import_library";
export type Job = typeof jobs.$inferSelect;

/** Adds work to the queue. With a uniqueKey, asking twice while the first is still waiting does nothing. */
export async function enqueue(type: JobType, payload: Record<string, unknown> = {}, options: { uniqueKey?: string; delayMs?: number; maxAttempts?: number } = {}, q: Q = db) {
  const [row] = await q.insert(jobs).values({
    type, payload, uniqueKey: options.uniqueKey ?? null, maxAttempts: options.maxAttempts ?? 5, runAt: new Date(Date.now() + (options.delayMs ?? 0)),
  }).onConflictDoNothing().returning({ id: jobs.id });
  return row?.id ?? null;
}

/** SKIP LOCKED lets several workers share the queue without ever taking the same job. */
export async function claimJob(): Promise<Job | null> {
  const [job] = await db.update(jobs).set({ status: "running", lockedAt: new Date(), attempts: sql`${jobs.attempts} + 1` })
    .where(eq(jobs.id, sql`(select id from ${jobs} where status = 'queued' and run_at <= now() order by run_at limit 1 for update skip locked)`)).returning();
  return job ?? null;
}
export const finishJob = (id: string) => db.update(jobs).set({ status: "done", finishedAt: new Date(), lastError: null }).where(eq(jobs.id, id));

export const backoffMs = (attempt: number) => Math.min(6 * 3_600_000, 30_000 * 2 ** (attempt - 1));

export async function failJob(job: Job, error: { message: string; retry: boolean; afterMs?: number }) {
  const again = error.retry && job.attempts < job.maxAttempts;
  await db.update(jobs).set(again
    ? { status: "queued", lastError: error.message, lockedAt: null, runAt: new Date(Date.now() + Math.max(error.afterMs ?? 0, backoffMs(job.attempts))) }
    : { status: "failed", lastError: error.message, finishedAt: new Date() }).where(eq(jobs.id, job.id));
  return again;
}

/** Work a crashed worker left behind goes back in the queue; old finished rows are cleared away. */
export async function recoverJobs(staleMinutes = 0) {
  await db.update(jobs).set({ status: "queued", lockedAt: null }).where(and(eq(jobs.status, "running"), lt(jobs.lockedAt, new Date(Date.now() - staleMinutes * 60_000))));
  await db.delete(jobs).where(and(inArray(jobs.status, ["done", "failed"]), lt(jobs.finishedAt, new Date(Date.now() - 14 * 86_400_000))));
}
export const touchJob = (id: string) => db.update(jobs).set({ lockedAt: new Date() }).where(eq(jobs.id, id));
