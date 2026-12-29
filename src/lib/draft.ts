import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { achievements, games } from "@/db/schema";
import { docRefs, type RichDoc } from "@/modules/journal/doc";

/** What the editor needs to draw achievement cards already in a document. */
export async function cardsIn(userId: string, doc: RichDoc | null) {
  const ids = docRefs(doc).achievements;
  if (!ids.length) return [];
  return db.select({ id: achievements.id, name: achievements.name, description: achievements.description, iconUrl: achievements.iconUrl, globalPercent: achievements.globalPercent, gameTitle: games.title }).from(achievements).innerJoin(games, eq(games.id, achievements.gameId)).where(and(eq(achievements.userId, userId), inArray(achievements.id, ids)));
}
export const gameTitle = async (userId: string, id: string | null | undefined) => (id ? (await db.select({ id: games.id, title: games.title, releaseYear: games.releaseYear }).from(games).where(and(eq(games.id, id), eq(games.userId, userId))))[0] ?? null : null);
