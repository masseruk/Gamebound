import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EntryEditor } from "@/components/entry-editor";
import { now } from "@/lib/clock";
import { cardsIn, gameTitle } from "@/lib/draft";
import { isUuid } from "@/lib/body";
import { requireUser } from "@/lib/session";
import { toLocalInput } from "@/lib/time";
import { getDraft, getEntry, journalTags, type DraftPayload } from "@/modules/journal/service";

export const metadata: Metadata = { title: "Edit entry" };
export default async function EditEntry({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, user = await requireUser(), row = isUuid(id) ? await getEntry(user.id, id) : null;
  if (!row) notFound();
  const e = row.entry, [draft, tags] = await Promise.all([getDraft(user.id, { entryId: id }), journalTags(user.id)]);
  const initial: DraftPayload = draft ? (draft.payload as DraftPayload) : { title: e.title ?? "", gameId: e.gameId, gameTitle: row.game?.title ?? null, content: e.content, entryAt: toLocalInput(e.entryAt, user.tz), playtimeMinutes: e.playtimeMinutes, sessionMinutes: e.sessionMinutes, progress: e.progress ?? "", tags: row.tags.map((t) => t.name), playthroughId: e.playthroughId ?? undefined, challengeId: e.challengeId };
  return <EntryEditor draftId={draft?.id ?? randomUUID()} entryId={id} initial={initial} game={await gameTitle(user.id, initial.gameId)} cards={await cardsIn(user.id, initial.content)} tags={tags.map((t) => t.name)} expectedUpdatedAt={e.updatedAt.toISOString()} now={toLocalInput(now(), user.tz)} hasDraft={!!draft} />;
}
