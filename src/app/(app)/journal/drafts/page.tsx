import type { Metadata } from "next";
import Link from "next/link";
import { bringBackEntry } from "@/app/actions/journal";
import { ActionButton } from "@/components/dialog";
import { DiscardDraft } from "@/components/entry-actions";
import { Empty, PageHeader, Section } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/time";
import { docText } from "@/modules/journal/doc";
import { listDeleted, listDrafts, type DraftPayload } from "@/modules/journal/service";

export const metadata: Metadata = { title: "Drafts" };
export default async function Drafts() {
  const user = await requireUser(), [drafts, deleted] = await Promise.all([listDrafts(user.id), listDeleted(user.id)]);
  return <><PageHeader title="Drafts" intro="Everything you type is saved here until you add it to the journal." />
    {drafts.length ? <ul className="max-w-3xl divide-y border-y">{drafts.map((d) => { const p = d.payload as DraftPayload; return <li key={d.id} className="flex items-start justify-between gap-4 py-4"><div className="min-w-0"><Link href={d.entryId ? `/journal/${d.entryId}/edit` : `/journal/new?draft=${d.id}`} className="font-book text-lg font-semibold hover:text-accent">{p.title || p.gameTitle || "Untitled"}</Link><p className="hint">{d.entryId ? "Changes to an entry" : "New entry"}, saved {formatDate(d.updatedAt, user.tz, "d LLLL, HH:mm")}</p><p className="mt-1 line-clamp-2 font-book text-muted">{docText(p.content)}</p></div><DiscardDraft id={d.id} /></li>; })}</ul> : <Empty title="No drafts">Unfinished writing will wait for you here.</Empty>}
    {deleted.length > 0 && <Section title="Recently deleted" className="max-w-3xl"><p className="hint mb-3">Removed for good 30 days after you deleted them.</p><ul className="divide-y border-y">{deleted.map((e) => <li key={e.id} className="flex items-center justify-between gap-4 py-3"><div><p className="font-semibold">{e.title ?? "Untitled"}</p><p className="hint">Deleted {formatDate(e.deletedAt!, user.tz)}</p></div><ActionButton action={bringBackEntry} input={e.id} small>Bring back</ActionButton></li>)}</ul></Section>}</>;
}
