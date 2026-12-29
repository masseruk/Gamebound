"use server";
import { z } from "zod";
import { run, uuid } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { fromLocalInput } from "@/lib/time";
import { deleteDraft, deleteEntry, restoreEntry, saveEntry } from "@/modules/journal/service";
import { deleteOriginals, updateScreenshots } from "@/modules/screenshots/service";

const minutes = z.number().int().min(0).max(6_000_000).nullable();
export const publishEntry = async (input: unknown) => run(z.object({
  id: uuid.optional(), draftId: uuid.nullish(), title: z.string().max(300).nullable(), gameId: uuid.nullable(), playthroughId: uuid.nullish(), challengeId: uuid.nullish(), content: z.unknown(), entryAt: z.string(),
  playtimeMinutes: minutes, sessionMinutes: minutes, progress: z.string().max(300).nullable(), tags: z.array(z.string().max(60)).max(30), expectedUpdatedAt: z.string().nullish(),
}), input, async (u, d) => {
  const entryAt = fromLocalInput(d.entryAt, u.tz);
  if (!entryAt) throw new UserError("Enter a valid date and time.");
  return (await saveEntry(u.id, { ...d, entryAt }, u.tz)).id;
});
export const removeEntry = async (input: unknown) => run(uuid, input, (u, id) => deleteEntry(u.id, id));
export const bringBackEntry = async (input: unknown) => run(uuid, input, async (u, id) => { await restoreEntry(u.id, id); });
export const discardDraft = async (input: unknown) => run(uuid, input, async (u, id) => { await deleteDraft(u.id, id); });

const ids = z.array(uuid).min(1, "Select at least one screenshot.").max(1000);
export const editShots = async (input: unknown) => run(z.object({ ids, gameId: uuid.nullable().optional(), status: z.enum(["inbox", "library", "dismissed"]).optional(), caption: z.string().trim().max(500).nullable().optional(), favourite: z.boolean().optional(), spoiler: z.boolean().optional(), capturedAt: z.string().optional() }), input, async (u, { ids, capturedAt, ...d }) => {
  const at = capturedAt === undefined ? undefined : fromLocalInput(capturedAt, u.tz);
  if (at === null) throw new UserError("Enter a valid date and time.");
  await updateScreenshots(u.id, ids, { ...d, ...(at ? { capturedAt: at } : {}) });
});
export const deleteShots = async (input: unknown) => run(ids, input, (u, d) => deleteOriginals(u.id, d));
