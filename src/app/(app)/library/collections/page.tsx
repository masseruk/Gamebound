import type { Metadata } from "next";
import Link from "next/link";
import { CollectionDialog, DeleteCollection } from "@/components/collection-forms";
import { Cover } from "@/components/game";
import { Empty, PageHeader } from "@/components/ui";
import { plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { cardsFor, listCollections } from "@/modules/library/service";

export const metadata: Metadata = { title: "Collections" };
export default async function Collections() {
  const user = await requireUser(), list = await listCollections(user.id), cards = new Map((await cardsFor(user.id, list.flatMap((c) => c.covers ?? []))).map((c) => [c.id, c]));
  return <><PageHeader title="Collections" intro="Your own shelves: childhood favourites, short games, things friends recommended. Monthly draws and themes can use them."><CollectionDialog label="New collection" tone="primary" /></PageHeader>
    {list.length ? <ul className="grid gap-x-8 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">{list.map((c) => <li key={c.id}><Link href={`/library?collection=${c.id}`} className="group block"><span className="grid grid-cols-4 gap-1.5">{Array.from({ length: 4 }, (_, i) => { const g = cards.get(c.covers?.[i] ?? ""); return g ? <Cover key={i} game={g} sizes="8rem" className="!rounded-sm" /> : <span key={i} className="aspect-[2/3] rounded-sm bg-surface" />; })}</span><span className="heading mt-3 block group-hover:text-accent">{c.name}</span></Link>{c.description && <p className="hint">{c.description}</p>}<div className="mt-1 flex items-center justify-between"><span className="hint">{plural(c.count, "game")}</span><span><CollectionDialog collection={c} label="Edit" tone="quiet" small /><DeleteCollection id={c.id} name={c.name} /></span></div></li>)}</ul>
      : <Empty title="No collections yet">Create one, then add games from their pages or by selecting several in the library.</Empty>}</>;
}
