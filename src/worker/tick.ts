import { and, eq, gte, isNull } from "drizzle-orm";
import { db } from "@/db";
import { backupRuns, integrationAccounts, monthlyChallenges, playthroughs, users, watchedFolders } from "@/db/schema";
import { now } from "@/lib/clock";
import { dayKey, daysRemaining, local, monthLabel, yearOf } from "@/lib/time";
import { ensureMonth, getCurrent } from "@/modules/challenge/service";
import { PROVIDERS, requestSync } from "@/modules/integrations/service";
import { purgeDeleted } from "@/modules/journal/service";
import { enqueue } from "@/modules/jobs/service";
import { memoriesFor } from "@/modules/memories/service";
import { notify } from "@/modules/notifications/service";
import { countScreenshots } from "@/modules/screenshots/service";
import { getPrefs, type Prefs } from "@/modules/settings/service";
import { activeYears } from "@/modules/stats/service";

const since = (d: Date | null) => (d ? now().getTime() - d.getTime() : Infinity);

/**
 * Runs every minute and asks "what should have happened by now?", rather than firing at exact times. A server
 * that was off at midnight catches up on the next tick, and every step is safe to repeat.
 */
export async function tick() {
  for (const user of await db.select().from(users)) {
    const prefs = await getPrefs(user.id);
    await ensureMonth(user.id, prefs);
    if (!user.setupCompletedAt) continue;
    await syncs(user.id, prefs);
    if (local(now(), prefs.timezone).hour >= prefs.settings.notifications.hour) await reminders(user.id, prefs);
    if (user.isAdmin) await backups(prefs);
  }
  for (const f of await db.select().from(watchedFolders).where(eq(watchedFolders.enabled, true))) {
    if (since(f.lastScanAt) > 5 * 60_000) await enqueue("scan_folder", { folderId: f.id }, { uniqueKey: `scan:${f.id}`, maxAttempts: 1 });
  }
  await purgeDeleted();
}

async function syncs(userId: string, { settings }: Prefs) {
  for (const a of await db.select().from(integrationAccounts).where(and(eq(integrationAccounts.userId, userId), eq(integrationAccounts.enabled, true)))) {
    // After a refused sign-in there is no point in trying again until the user has changed something.
    if (!PROVIDERS[a.provider] || a.status === "auth_error") continue;
    const own = Number(a.config.syncHours) || settings.sync.ownershipHours;
    if (since(a.lastSyncAt) > own * 3_600_000 && since(a.updatedAt) > (a.status === "error" ? 3_600_000 : 0)) await requestSync(userId, a.provider, "scheduled");
    else if (PROVIDERS[a.provider].fetchAchievements && since(a.lastProgressSyncAt) > settings.sync.progressMinutes * 60_000 && a.status === "ok"
      && (await db.$count(playthroughs, and(eq(playthroughs.userId, userId), eq(playthroughs.status, "playing"))))) await requestSync(userId, a.provider, "scheduled", "progress");
  }
}

async function reminders(userId: string, prefs: Prefs) {
  const { timezone: tz, settings } = prefs, at = now();
  const { challenge, current } = await getCurrent(userId, prefs);
  const label = monthLabel(challenge.month, "LLLL");
  if (challenge.state === "AVAILABLE") await notify(userId, { type: "selection_available", key: `available:${challenge.month}`, title: `Your ${label} selection is ready`, body: "Draw a shortlist and choose your next Game of the Month.", url: "/month" });
  const left = daysRemaining(challenge.month, at, tz);
  if (challenge.state === "ACTIVE" && current && left <= settings.notifications.deadlineDays) {
    await notify(userId, { type: "deadline", key: `deadline:${current.attempt.id}`, title: left === 1 ? `Last day for ${current.game.title}` : `${left} days left for ${current.game.title}`, body: `${label} ends soon. Unfinished is fine too: you can carry on afterwards.`, url: "/month" });
  }
  const waiting = await countScreenshots(userId, ["inbox"]);
  if (waiting) await notify(userId, { type: "screenshots_waiting", key: `inbox:${local(at, tz).toFormat("kkkk-'W'WW")}`, title: `${waiting} ${waiting === 1 ? "screenshot is" : "screenshots are"} waiting`, body: "Sort them in your inbox when you have a minute.", url: "/screenshots/inbox" });
  const day = dayKey(at, tz);
  if (Object.values(settings.notifications.types.memories).some(Boolean)) {
    const found = await memoriesFor(userId, day, tz);
    if (found.length) await notify(userId, { type: "memories", key: `memories:${day}`, title: "On this day", body: `${found.length} ${found.length === 1 ? "memory" : "memories"} from earlier years${found[0].gameTitle ? `, including ${found[0].gameTitle}` : ""}.`, url: "/memories" });
  }
  const year = yearOf(challenge.month) - 1;
  if (challenge.month.slice(5, 7) === "01" && (await activeYears(userId, tz)).includes(year) && (await db.$count(monthlyChallenges, and(eq(monthlyChallenges.userId, userId), eq(monthlyChallenges.month, `${year}-12-01`))))) {
    await notify(userId, { type: "retrospective", key: `retrospective:${year}`, title: `Your ${year} in games`, body: "The year is over. See how it went.", url: `/year/${year}` });
  }
}

async function backups({ timezone: tz, settings: { backup } }: Prefs) {
  if (!backup.enabled) return;
  const at = local(now(), tz);
  if (at.hour < backup.hour) return;
  const from = at.startOf("day").minus({ days: backup.everyDays - 1 }).toJSDate();
  // One attempt a day whether it works or not; a failure is shown in Settings.
  if (await db.$count(backupRuns, and(eq(backupRuns.trigger, "scheduled"), gte(backupRuns.startedAt, from)))) return;
  await enqueue("backup", { trigger: "scheduled", includeMedia: backup.includeMedia, keep: backup.keep }, { uniqueKey: "backup", maxAttempts: 1 });
}
export const unfinishedBackups = () => db.update(backupRuns).set({ status: "failed", error: "The server stopped while this backup was running.", finishedAt: new Date() }).where(and(eq(backupRuns.status, "running"), isNull(backupRuns.finishedAt)));
