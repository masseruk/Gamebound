import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { and, desc, eq, isNull } from "drizzle-orm";
import { ReviewForm } from "@/components/review-form";
import { accentVars, Cover } from "@/components/game";
import { db } from "@/db";
import { games, playthroughs } from "@/db/schema";
import { isUuid } from "@/lib/body";
import { cardsIn } from "@/lib/draft";
import { requireUser } from "@/lib/session";
import { gameReviews } from "@/modules/reviews/service";
import { listScreenshots } from "@/modules/screenshots/service";

export const metadata: Metadata = { title: "Review" };
export default async function ReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ review?: string; playthrough?: string }> }) {
  const { id } = await params, s = await searchParams, user = await requireUser(), [g] = isUuid(id) ? await db.select().from(games).where(and(eq(games.id, id), eq(games.userId, user.id), isNull(games.deletedAt))) : [];
  if (!g) notFound();
  const [reviews, plays, shots] = await Promise.all([gameReviews(id), db.select().from(playthroughs).where(eq(playthroughs.gameId, id)).orderBy(desc(playthroughs.number)), listScreenshots(user.id, { gameId: id, limit: 60 })]);
  const target = s.playthrough ?? plays[0]?.id ?? null, r = (s.review ? reviews.find((x) => x.review.id === s.review) : reviews.find((x) => x.review.playthroughId === target))?.review;
  const initial = r ? { id: r.id, playthroughId: r.playthroughId, overall: r.overall, ratings: r.ratings, body: r.body, favouriteMoments: r.favouriteMoments, liked: r.liked, disliked: r.disliked, wouldRecommend: r.wouldRecommend, wouldReplay: r.wouldReplay, favouriteScreenshotId: r.favouriteScreenshotId } : { playthroughId: plays.some((p) => p.id === target) ? target : null, overall: null, ratings: {}, body: null, favouriteMoments: null, liked: null, disliked: null, wouldRecommend: null, wouldReplay: null, favouriteScreenshotId: null };
  return <div style={accentVars(g.accent)}><header className="mb-10 flex items-end gap-5"><Cover game={g} sizes="6rem" className="w-20" /><h1 className="title">What did you think of {g.title}?</h1></header><ReviewForm gameId={id} initial={initial} playthroughs={plays.map((p) => ({ id: p.id, label: `Playthrough ${p.number}` }))} shots={shots.map(({ s: x }) => ({ id: x.id, caption: x.caption }))} cards={await cardsIn(user.id, initial.body)} /></div>;
}
