import type { Metadata } from "next";
import Link from "next/link";
import { DeleteGenre, GenreDialog } from "@/components/genre-forms";
import { LinkButton, PageHeader, Section } from "@/components/ui";
import { plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { facets } from "@/modules/library/service";
import { listOwnGenres } from "@/modules/metadata/genres";

export const metadata: Metadata = { title: "Genres" };
const href = (name: string) => `/library?genre=${encodeURIComponent(name)}`;
export default async function Genres() {
  const user = await requireUser(), [own, { genres }] = await Promise.all([listOwnGenres(user.id), facets(user.id)]);
  const mine = new Set(own.map((g) => g.name.toLowerCase())), others = genres.filter((g) => !mine.has(g.value.toLowerCase()));
  return <><PageHeader title="Genres" intro="Make genres of your own and use them in filters, monthly draws and themes."><LinkButton href="/library">Back to the library</LinkButton><GenreDialog label="New genre" tone="primary" /></PageHeader>
    <Section title="Your genres" className="max-w-3xl">{own.length ? <ul className="divide-y border-y">{own.map((g) => <li key={g.id} className="flex flex-wrap items-center gap-x-4 py-1.5"><Link href={href(g.name)} className="min-w-0 basis-full pt-2 font-semibold break-words hover:text-accent sm:flex-1 sm:basis-0 sm:py-2">{g.name}</Link><span className="hint tabular-nums">{plural(g.count, "game")}</span><span><GenreDialog genre={g} label="Rename" tone="quiet" small /><DeleteGenre id={g.id} name={g.name} count={g.count} /></span></li>)}</ul>
      : <p className="text-muted">None yet. Create one here, or type a new one when you edit a game.</p>}
      <p className="hint mt-3">To add one to games, choose Select several in the <Link href="/library" className="link">library</Link>, pick the games, then Add genres.</p></Section>
    {others.length > 0 && <Section title="From your libraries" className="max-w-3xl"><p className="hint mb-3">These come from IGDB and your shops.</p><ul className="flex flex-wrap gap-2">{others.map((g) => <li key={g.value}><Link href={href(g.value)} className="inline-flex min-h-9 items-center gap-2 rounded-md bg-raised px-3 text-sm hover:text-accent">{g.value}<span className="hint tabular-nums">{g.n}</span></Link></li>)}</ul></Section>}</>;
}
