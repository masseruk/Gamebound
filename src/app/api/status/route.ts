import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { jobs } from "@/db/schema";
import { api, json } from "@/lib/api";
import { listRuns } from "@/modules/integrations/service";

/** Polled while an import, sync or backup is under way. */
export const GET = async (request: Request) => api(request, async (user) => {
  const [runs, busy] = await Promise.all([listRuns(user.id, 8), db.selectDistinct({ type: jobs.type }).from(jobs).where(inArray(jobs.status, ["queued", "running"]))]);
  return json({ runs: runs.map(({ id, provider, kind, status, processed, total, added, updated, removed, message, trigger, createdAt }) => ({ id, provider, kind, status, processed, total, added, updated, removed, message, trigger, createdAt })), busy: busy.map((b) => b.type) });
});
