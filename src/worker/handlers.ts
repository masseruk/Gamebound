import type { Storefront } from "@/db/schema";
import { HttpError } from "@/lib/http";
import { log } from "@/lib/log";
import { createBackup } from "@/modules/backup/service";
import { CredentialError, PrivacyError } from "@/modules/integrations/types";
import { enrichBatch, runImport, runLibrarySync } from "@/modules/integrations/service";
import { claimJob, enqueue, failJob, finishJob, touchJob, type Job, type JobType } from "@/modules/jobs/service";
import { findDuplicates } from "@/modules/library/duplicates";
import type { LibraryItem } from "@/modules/library/importer";
import { deliver } from "@/modules/notifications/service";
import { scanFolder } from "@/modules/screenshots/folders";
import type { Channel } from "@/modules/settings/schema";

const s = (v: unknown) => String(v);
const handlers: Record<JobType, (p: Record<string, unknown>, job: Job) => Promise<unknown>> = {
  sync_library: (p, j) => runLibrarySync(s(p.userId), s(p.provider), s(p.runId), j.attempts >= j.maxAttempts),
  sync_progress: (p, j) => runLibrarySync(s(p.userId), s(p.provider), s(p.runId), j.attempts >= j.maxAttempts, true),
  import_library: (p) => runImport(p as { userId: string; storefront: Storefront; runId: string; complete: boolean; items: LibraryItem[] }),
  enrich_metadata: async (p) => {
    // A short batch at a time, so other work is not kept waiting behind a large library.
    if (await enrichBatch(s(p.userId))) await enqueue("enrich_metadata", { ...p, step: Number(p.step ?? 0) + 1 }, { uniqueKey: `enrich:${p.userId}:${Number(p.step ?? 0) % 2 ? "a" : "b"}` });
    else await enqueue("find_duplicates", p, { uniqueKey: `duplicates:${p.userId}` });
  },
  find_duplicates: (p) => findDuplicates(s(p.userId)),
  deliver_notification: (p) => deliver(s(p.notificationId), p.channel as Channel),
  scan_folder: (p, j) => scanFolder(s(p.folderId), () => touchJob(j.id)),
  backup: (p, j) => createBackup({ trigger: p.trigger === "manual" ? "manual" : "scheduled", includeMedia: p.includeMedia !== false, keep: Number(p.keep ?? 14), onStep: () => touchJob(j.id) }),
};

/** Takes one job from the queue. Returns false when there is nothing to do. */
export async function workOnce(): Promise<boolean> {
  const job = await claimJob();
  if (!job) return false;
  const beat = setInterval(() => void touchJob(job.id).catch(() => undefined), 60_000);
  try {
    await handlers[job.type as JobType](job.payload, job);
    await finishJob(job.id);
  } catch (error) {
    const permanent = error instanceof CredentialError || error instanceof PrivacyError || (error instanceof HttpError && !error.transient);
    const again = await failJob(job, { message: (error as Error).message, retry: !permanent, afterMs: error instanceof HttpError ? error.retryAfterMs : undefined });
    log[again ? "warn" : "error"](`Job ${job.type} failed${again ? "; it will be tried again" : ""}`, error);
  } finally { clearInterval(beat); }
  return true;
}
