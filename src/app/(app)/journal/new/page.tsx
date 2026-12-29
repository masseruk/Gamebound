import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EntryEditor } from "@/components/entry-editor";
import { now } from "@/lib/clock";
import { cardsIn, gameTitle } from "@/lib/draft";
import { isUuid } from "@/lib/body";
import { requireUser } from "@/lib/session";
import { toLocalInput } from "@/lib/time";
import { getCurrent } from "@/modules/challenge/service";
import { getDraft, journalTags, type DraftPayload } from "@/modules/journal/service";

export const metadata: Metadata = { title: "Write" };
export default async function NewEntry({ searchParams }: { searchParams: Promise<{ game?: string; date?: string; draft?: string }> }) {
  const user = await requireUser(), s = await searchParams, today = toLocalInput(now(), user.tz), tags = (await journalTags(user.id)).map((t) => t.name);
  const draft = isUuid(s.draft) ? await getDraft(user.id, { id: s.draft }) : null;
  if (s.draft && !draft) redirect("/journal/new");
  if (draft?.entryId) redirect(`/journal/${draft.entryId}/edit`);
  // With nothing chosen, the likeliest subject is the current Game of the Month. It can be changed or cleared.
  const wanted = draft ? (draft.payload as DraftPayload).gameId : isUuid(s.game) ? s.game : s.date ? null : (await getCurrent(user.id, { timezone: user.tz, settings: user.settings })).current?.game.id;
  const game = await gameTitle(user.id, wanted);
  const entryAt = /^\d{4}-\d{2}-\d{2}$/.test(s.date ?? "") ? `${s.date}T12:00` : today;
  const initial: DraftPayload = draft ? (draft.payload as DraftPayload) : { title: "", gameId: game?.id ?? null, gameTitle: game?.title ?? null, content: { type: "doc" }, entryAt, playtimeMinutes: null, sessionMinutes: null, progress: "", tags: [] };
  return <EntryEditor draftId={draft?.id ?? randomUUID()} entryId={null} initial={initial} game={game} cards={await cardsIn(user.id, initial.content)} tags={tags} expectedUpdatedAt={null} now={today} hasDraft={!!draft} />;
}
