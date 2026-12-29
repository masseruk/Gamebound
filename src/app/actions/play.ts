"use server";
import { z } from "zod";
import { COMPLETION_TYPES } from "@/db/schema";
import { run, uuid } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { RATING_CATEGORIES } from "@/lib/labels";
import { fromLocalInput } from "@/lib/time";
import { deleteReview, saveReview } from "@/modules/reviews/service";
import { adjustPlaytime, completeGame, deleteCompletion, deleteSession, recordSession, setPlaythroughStatus, startTimer, stopTimer } from "@/modules/tracking/service";
import { deleteNomination, saveCategory, saveNomination } from "@/modules/awards/service";

const optional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
/** A date typed by the user is in their timezone, not the server's. */
const when = (value: string, tz: string) => { const d = fromLocalInput(value, tz); if (!d) throw new UserError("Enter a valid date and time."); return d; };

export const track = async (input: unknown) => run(z.object({ gameId: uuid, status: z.enum(["playing", "paused", "abandoned"]) }), input, async (u, d) => { await setPlaythroughStatus(u.id, d.gameId, d.status); });
export const complete = async (input: unknown) => run(z.object({ gameId: uuid, type: z.enum(COMPLETION_TYPES), completedAt: z.string(), playtimeMinutes: z.number().int().min(0).max(6_000_000).nullable(), note: optional(2000) }), input, async (u, d) => {
  const r = await completeGame(u.id, { ...d, completedAt: when(d.completedAt, u.tz) });
  return { playthroughId: r.playthroughId, coins: r.challenge?.coins ?? null, balance: r.challenge?.balance ?? null };
}, { refresh: false });
export const removeCompletion = async (input: unknown) => run(uuid, input, (u, id) => deleteCompletion(u.id, id));

export const saveSession = async (input: unknown) => run(z.object({ id: uuid.optional(), gameId: uuid, endedAt: z.string(), minutes: z.number().int().min(1, "Enter how long you played."), platform: optional(80), notes: optional(2000), platformCounted: z.boolean().optional() }), input, async (u, { minutes, ...d }) => {
  const endedAt = when(d.endedAt, u.tz);
  await recordSession(u.id, { ...d, startedAt: new Date(endedAt.getTime() - minutes * 60_000), endedAt });
});
export const removeSession = async (input: unknown) => run(uuid, input, async (u, id) => { await deleteSession(u.id, id); });
export const beginTimer = async (input: unknown) => run(uuid, input, async (u, id) => { await startTimer(u.id, id); });
export const endTimer = async (input: unknown) => run(z.object({ discard: z.boolean().optional(), notes: optional(2000) }), input, (u, d) => stopTimer(u.id, d));
export const correctPlaytime = async (input: unknown) => run(z.object({ gameId: uuid, minutes: z.number().int().min(0).max(6_000_000), reason: optional(300) }), input, (u, d) => adjustPlaytime(u.id, d.gameId, d.minutes, d.reason));

const rating = z.number().min(0).max(10).nullable();
export const writeReview = async (input: unknown) => run(z.object({
  id: uuid.optional(), gameId: uuid, playthroughId: uuid.nullable(), overall: rating, ratings: z.partialRecord(z.enum(Object.keys(RATING_CATEGORIES) as [keyof typeof RATING_CATEGORIES]), rating), body: z.unknown(),
  favouriteMoments: optional(10_000), liked: optional(10_000), disliked: optional(10_000), wouldRecommend: z.boolean().nullable(), wouldReplay: z.boolean().nullable(), favouriteScreenshotId: uuid.nullable(),
}), input, async (u, d) => { await saveReview(u.id, d as Parameters<typeof saveReview>[1]); });
export const removeReview = async (input: unknown) => run(uuid, input, async (u, id) => { await deleteReview(u.id, id); });

export const nominate = async (input: unknown) => run(z.object({ id: uuid.optional(), categoryId: uuid, year: z.number().int().min(1970).max(2200), gameId: uuid.nullable(), screenshotId: uuid.nullable(), entryId: uuid.nullable(), result: z.enum(["nominee", "runner_up", "winner"]), note: optional(5000) }), input, (u, d) => saveNomination(u.id, d));
export const removeNomination = async (input: unknown) => run(uuid, input, async (u, id) => { await deleteNomination(u.id, id); });
export const editCategory = async (input: unknown) => run(z.object({ id: uuid.optional(), name: z.string().trim().min(1, "Give the category a name.").max(80), kind: z.enum(["game", "moment", "screenshot"]), archived: z.boolean() }), input, (u, d) => saveCategory(u.id, d));
