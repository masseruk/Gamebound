import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { playthroughs, reviews, screenshots } from "@/db/schema";
import { now } from "@/lib/clock";
import { UserError } from "@/lib/errors";
import { RATING_CATEGORIES } from "@/lib/labels";
import { docText, isEmptyDoc, sanitizeDoc } from "@/modules/journal/doc";
import { ownGame } from "@/modules/tracking/service";

export type ReviewInput = {
  id?: string; gameId: string; playthroughId: string | null; overall: number | null; ratings: Record<string, number | null>; body: unknown;
  favouriteMoments: string | null; liked: string | null; disliked: string | null; wouldRecommend: boolean | null; wouldReplay: boolean | null; favouriteScreenshotId: string | null;
};
export const isRating = (n: number) => n >= 0 && n <= 10 && Number.isInteger(n * 2);

/** One review for each playthrough; saving again edits it. The overall score is whatever the user chose, never an average. */
export async function saveReview(userId: string, input: ReviewInput) {
  await ownGame(userId, input.gameId);
  const ratings = Object.fromEntries(Object.entries(input.ratings).filter((e): e is [string, number] => e[1] !== null && e[0] in RATING_CATEGORIES));
  if ((input.overall !== null && !isRating(input.overall)) || Object.values(ratings).some((r) => !isRating(r))) throw new UserError("Ratings go from 0 to 10 in half points.");
  if (input.playthroughId && !(await db.$count(playthroughs, and(eq(playthroughs.id, input.playthroughId), eq(playthroughs.gameId, input.gameId))))) throw new UserError("That playthrough belongs to another game.");
  if (input.favouriteScreenshotId && !(await db.$count(screenshots, and(eq(screenshots.id, input.favouriteScreenshotId), eq(screenshots.userId, userId))))) throw new UserError("That screenshot no longer exists.");
  const body = sanitizeDoc(input.body);
  const values = {
    overall: input.overall, ratings, body, bodyText: docText(body), favouriteMoments: input.favouriteMoments, liked: input.liked, disliked: input.disliked, wouldRecommend: input.wouldRecommend, wouldReplay: input.wouldReplay, favouriteScreenshotId: input.favouriteScreenshotId,
  };
  if (input.overall === null && !Object.keys(ratings).length && isEmptyDoc(body) && ![input.liked, input.disliked, input.favouriteMoments].some(Boolean)) throw new UserError("Add a rating or write something first.");
  const [existing] = await db.select().from(reviews).where(and(eq(reviews.userId, userId), eq(reviews.gameId, input.gameId), input.id ? eq(reviews.id, input.id) : input.playthroughId ? eq(reviews.playthroughId, input.playthroughId) : isNull(reviews.playthroughId))).limit(1);
  if (existing) return (await db.update(reviews).set(values).where(eq(reviews.id, existing.id)).returning())[0];
  return (await db.insert(reviews).values({ userId, gameId: input.gameId, playthroughId: input.playthroughId, reviewedAt: now(), ...values }).returning())[0];
}
export const gameReviews = (gameId: string) => db.select({ review: reviews, number: playthroughs.number }).from(reviews).leftJoin(playthroughs, eq(playthroughs.id, reviews.playthroughId)).where(eq(reviews.gameId, gameId)).orderBy(desc(reviews.reviewedAt));
export const deleteReview = (userId: string, id: string) => db.delete(reviews).where(and(eq(reviews.id, id), eq(reviews.userId, userId)));
