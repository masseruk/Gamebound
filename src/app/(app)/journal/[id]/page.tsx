import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { removeEntry } from "@/app/actions/journal";
import { DeleteEntry } from "@/components/entry-actions";
import { accentVars, Backdrop } from "@/components/game";
import { loadRefs, RichDocView } from "@/components/rich-doc";
import { LinkButton } from "@/components/ui";
import { formatMinutes } from "@/lib/format";
import { isUuid } from "@/lib/body";
import { requireUser } from "@/lib/session";
import { formatDate, monthLabel } from "@/lib/time";
import { getEntry } from "@/modules/journal/service";

type Props = { params: Promise<{ id: string }> };
const load = async (id: string) => { const user = await requireUser(); return { user, row: isUuid(id) ? await getEntry(user.id, id) : null }; };
export async function generateMetadata({ params }: Props): Promise<Metadata> { const { row } = await load((await params).id); return { title: row?.entry.title ?? (row?.game ? `On ${row.game.title}` : "Entry") }; }
export default async function Entry({ params }: Props) {
  const { user, row } = await load((await params).id);
  if (!row) notFound();
  const { entry: e, game, challenge, tags, previous, next } = row, refs = await loadRefs(user.id, [e.content]);
  const notes = [e.progress, e.sessionMinutes && `${formatMinutes(e.sessionMinutes)} this session`, e.playtimeMinutes && `${formatMinutes(e.playtimeMinutes)} in total`].filter(Boolean);
  return <div style={game ? accentVars(game.accent) : undefined}>{game && <div className="opacity-45"><Backdrop game={game} /></div>}
    <article className="relative mx-auto max-w-[44rem] pt-6 sm:pt-16">
      <header className="mb-10"><p className="text-text/85"><time dateTime={e.entryAt.toISOString()}>{formatDate(e.entryAt, user.tz, "cccc d LLLL yyyy, HH:mm")}</time></p><h1 className="title mt-2 !text-[clamp(2rem,1.4rem+2.4vw,3.2rem)]">{e.title ?? (game ? `On ${game.title}` : "Untitled")}</h1>
        <p className="mt-4 text-text/85">{game && <Link href={`/games/${game.id}`} className="link">{game.title}</Link>}{challenge && <>{game ? ", " : ""}<Link href={`/month/${challenge.month.slice(0, 7)}`} className="link">Game of the Month for {monthLabel(challenge.month)}</Link></>}</p>
        {notes.length > 0 && <p className="hint mt-1">{notes.join(" · ")}</p>}{e.retrospective && <p className="hint mt-1">Written on {formatDate(e.createdAt, user.tz)}, looking back.</p>}</header>
      <RichDocView doc={e.content} refs={refs} />
      {tags.length > 0 && <p className="mt-12 flex flex-wrap gap-x-4 gap-y-1">{tags.map((t) => <Link key={t.id} href={`/journal?tag=${t.id}`} className="link text-sm">{t.name}</Link>)}</p>}
      <div className="mt-10 flex flex-wrap items-center gap-2 border-t pt-5"><LinkButton href={`/journal/${e.id}/edit`}>Edit</LinkButton><DeleteEntry id={e.id} action={removeEntry} /><span className="hint ml-auto">{e.wordCount.toLocaleString("en-GB")} words</span></div>
      <nav aria-label="Entries" className="mt-10 grid gap-6 sm:grid-cols-2">{previous ? <Link href={`/journal/${previous.id}`} rel="prev" className="group"><span className="hint">Earlier, {formatDate(previous.entryAt, user.tz, "d LLL yyyy")}</span><span className="block font-book text-lg font-semibold group-hover:text-accent">{previous.title ?? "Untitled"}</span></Link> : <span />}{next && <Link href={`/journal/${next.id}`} rel="next" className="group sm:text-right"><span className="hint">Later, {formatDate(next.entryAt, user.tz, "d LLL yyyy")}</span><span className="block font-book text-lg font-semibold group-hover:text-accent">{next.title ?? "Untitled"}</span></Link>}</nav>
    </article></div>;
}
