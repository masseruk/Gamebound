import { and, asc, desc, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { achievements, achievementSnapshots, gameOwnership, games, type Ownership } from "@/db/schema";
import { now } from "@/lib/clock";
import type { AchievementData } from "@/modules/integrations/types";

/** Stores what the platform reports. Achievements seen unlocked for the first time without a date are marked as estimates. */
export async function storeAchievements(own: Pick<Ownership, "id" | "gameId" | "userId" | "achievementsSyncedAt">, list: AchievementData[] | null) {
  const at = now();
  await db.transaction(async (tx) => {
    await tx.update(gameOwnership).set({ achievementsSyncedAt: at, hasAchievements: !!list?.length }).where(eq(gameOwnership.id, own.id));
    if (!list?.length) return;
    const before = new Map((await tx.select().from(achievements).where(eq(achievements.ownershipId, own.id))).map((a) => [a.apiName, a]));
    const values = list.map((a, sort) => {
      const old = before.get(a.apiName);
      // On the very first sync an undated unlock could be from any time, so it gets no date at all.
      const noticed = a.unlocked && !a.unlockedAt ? (old?.unlocked ? old.unlockedAt : own.achievementsSyncedAt ? at : null) : null;
      return {
        userId: own.userId, gameId: own.gameId, ownershipId: own.id, apiName: a.apiName, name: a.name, description: a.description, iconUrl: a.iconUrl, iconLockedUrl: a.iconLockedUrl, hidden: a.hidden,
        globalPercent: a.globalPercent ?? old?.globalPercent ?? null, unlocked: a.unlocked, unlockedAt: a.unlockedAt ?? noticed, unlockEstimated: !!noticed, sort,
      };
    });
    for (let i = 0; i < values.length; i += 500) {
      await tx.insert(achievements).values(values.slice(i, i + 500)).onConflictDoUpdate({
        target: [achievements.ownershipId, achievements.apiName],
        set: Object.fromEntries(["name", "description", "icon_url", "icon_locked_url", "hidden", "global_percent", "unlocked", "unlocked_at", "unlock_estimated", "sort"]
          .map((c) => [c.replace(/_(\w)/g, (_, x: string) => x.toUpperCase()), sql.raw(`excluded.${c}`)])),
      });
    }
    const unlocked = values.filter((v) => v.unlocked).length;
    const [last] = await tx.select().from(achievementSnapshots).where(eq(achievementSnapshots.gameId, own.gameId)).orderBy(desc(achievementSnapshots.capturedAt)).limit(1);
    if (!last || last.unlocked !== unlocked || last.total !== values.length) await tx.insert(achievementSnapshots).values({ userId: own.userId, gameId: own.gameId, unlocked, total: values.length, capturedAt: at });
  });
}

export const gameAchievements = (gameId: string) => db.select().from(achievements).where(eq(achievements.gameId, gameId)).orderBy(desc(achievements.unlocked), sql`${achievements.unlockedAt} desc nulls last`, asc(achievements.sort));

export const recentUnlocks = (userId: string, limit = 8, range?: { start: Date; end: Date }, gameId?: string) =>
  db.select({ a: achievements, gameTitle: games.title }).from(achievements).innerJoin(games, eq(games.id, achievements.gameId))
    .where(and(eq(achievements.userId, userId), eq(achievements.unlocked, true), isNotNull(achievements.unlockedAt), gameId ? eq(achievements.gameId, gameId) : undefined,
      range ? and(gte(achievements.unlockedAt, range.start), lt(achievements.unlockedAt, range.end)) : undefined))
    .orderBy(desc(achievements.unlockedAt)).limit(limit);
