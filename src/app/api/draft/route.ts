import { z } from "zod";
import { api, json } from "@/lib/api";
import { saveDraft, type DraftPayload } from "@/modules/journal/service";

const minutes = z.number().int().nullable();
const schema = z.object({
  draftId: z.uuid(), entryId: z.uuid().nullable(),
  payload: z.object({ title: z.string().max(300), gameId: z.uuid().nullable(), gameTitle: z.string().nullish(), content: z.object({ type: z.literal("doc") }).loose(), entryAt: z.string().max(40), playtimeMinutes: minutes, sessionMinutes: minutes, progress: z.string().max(300), tags: z.array(z.string().max(60)).max(30), playthroughId: z.uuid().nullish(), challengeId: z.uuid().nullish() }),
});
/** A route rather than an action so the last save can finish after the page has closed. */
export async function PUT(request: Request) {
  return api(request, async (user) => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "The draft could not be read." }, 400);
    return json({ savedAt: await saveDraft(user.id, { ...parsed.data, payload: parsed.data.payload as DraftPayload }) });
  });
}
