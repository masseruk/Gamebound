import type { Metadata } from "next";
import Link from "next/link";
import { merge, notDuplicates } from "@/app/actions/library";
import { ActionButton, Confirm } from "@/components/dialog";
import { Cover } from "@/components/game";
import { Empty, LinkButton, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { listSuggestions } from "@/modules/library/duplicates";
import { cardsFor } from "@/modules/library/service";
import { STOREFRONT_LABEL } from "@/lib/labels";

export const metadata: Metadata = { title: "Possible duplicates" };
export default async function Duplicates() {
  const user = await requireUser(), rows = await listSuggestions(user.id), cards = new Map((await cardsFor(user.id, [...new Set(rows.flatMap((r) => [r.a.id, r.b.id]))])).map((c) => [c.id, c]));
  return <><PageHeader title="Possible duplicates" intro="These look like the same game owned twice. Merging keeps everything recorded against both: playtime, journal, screenshots and history. Different editions and remakes are only ever suggested, never merged for you." />
    {rows.length ? <ul className="divide-y border-y">{rows.map((r) => <li key={r.id} className="py-6"><p className="mb-4">{r.reason}</p><div className="grid gap-6 lg:grid-cols-[1fr_1fr_auto] lg:items-center">{[[r.a, r.b], [r.b, r.a]].map(([g, other]) => { const c = cards.get(g.id); return <div key={g.id} className="flex items-center gap-4"><Cover game={g} sizes="4rem" className="w-14 shrink-0" /><div className="min-w-0"><Link href={`/games/${g.id}`} className="font-semibold hover:text-accent">{g.title}</Link><p className="hint">{[g.releaseYear, c?.platforms.join(", "), c?.stores.map((s) => STOREFRONT_LABEL[s]).join(", ")].filter(Boolean).join(" · ")}</p>
      <Confirm label="Keep this one" small className="mt-2" title={`Merge into ${g.title}?`} body={`Everything recorded for the other entry, "${other.title}", moves here. If it turns out to be wrong, each copy can be separated again from the game's page.`} confirm="Merge" action={merge} input={{ keep: g.id, remove: other.id }} /></div></div>; })}<ActionButton action={notDuplicates} input={r.id} tone="quiet" small>They are different games</ActionButton></div></li>)}</ul>
      : <Empty title="No duplicates to look at" action={<LinkButton href="/library">Back to the library</LinkButton>}>New ones appear here after a library is synchronised.</Empty>}</>;
}
