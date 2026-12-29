import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { games, monthlyAttempts, monthlyChallenges, playthroughs } from "@/db/schema";
import { api, json } from "@/lib/api";
import { isUuid } from "@/lib/body";
import { now } from "@/lib/clock";
import { monthLabel } from "@/lib/time";
import { recentUnlocks } from "@/modules/achievements/service";
import { lastEntryFor } from "@/modules/journal/service";
import { listScreenshots } from "@/modules/screenshots/service";
import { gamePlaytime } from "@/modules/tracking/playtime";

/** What the editor offers once a game is chosen: recent pictures, new achievements, and what the entry can belong to. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return api(request, async (user) => {
    if (!isUuid(id) || !(await db.$count(games, and(eq(games.id, id), eq(games.userId, user.id))))) return json({ error: "That game is not in your library." }, 404);
    const last = await lastEntryFor(id), end = new Date(now().getTime() + 60_000);
    const [shots, unlocks, plays, months, time] = await Promise.all([
      listScreenshots(user.id, { gameId: id, limit: 24 }), recentUnlocks(user.id, 40, last ? { start: last.entryAt, end } : { start: new Date(end.getTime() - 30 * 86_400_000), end }, id),
      db.select().from(playthroughs).where(eq(playthroughs.gameId, id)).orderBy(desc(playthroughs.number)),
      db.selectDistinct({ id: monthlyChallenges.id, month: monthlyChallenges.month }).from(monthlyAttempts).innerJoin(monthlyChallenges, eq(monthlyChallenges.id, monthlyAttempts.challengeId)).where(and(eq(monthlyAttempts.gameId, id), ne(monthlyAttempts.status, "rerolled"))).orderBy(desc(monthlyChallenges.month)),
      gamePlaytime(user.id, id)]);
    return json({
      shots: shots.map(({ s }) => ({ id: s.id, width: s.width, height: s.height, caption: s.caption })), sinceEntry: !!last,
      achievements: unlocks.map(({ a, gameTitle }) => ({ id: a.id, name: a.name, description: a.description, iconUrl: a.iconUrl, globalPercent: a.globalPercent, gameTitle, estimated: a.unlockEstimated })),
      playthroughs: plays.map((p) => ({ id: p.id, label: `Playthrough ${p.number}` })), challenges: months.map((m) => ({ id: m.id, label: monthLabel(m.month) })), minutes: time.minutes,
    });
  });
}
