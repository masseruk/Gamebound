import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AttemptList } from "@/components/attempts";
import { DayEvents } from "@/components/day-events";
import { EntryRow } from "@/components/entry-row";
import { Backdrop, Cover, accentVars } from "@/components/game";
import { Lightbox } from "@/components/lightbox";
import { Empty, Facts, LinkButton, Section } from "@/components/ui";
import { now } from "@/lib/clock";
import { formatMinutes, plural } from "@/lib/format";
import { OUTCOME_LABEL } from "@/lib/labels";
import { requireUser } from "@/lib/session";
import { addMonths, monthBounds, monthKey, monthLabel } from "@/lib/time";
import { headline, monthEvents, outcomeOf } from "@/modules/calendar/service";
import { countEntries, listEntries } from "@/modules/journal/service";
import { listScreenshots } from "@/modules/screenshots/service";
import { monthHistory } from "@/modules/stats/service";
import { db } from "@/db";
import { games } from "@/db/schema";
import { eq } from "drizzle-orm";

type Props = { params: Promise<{ month: string }> };
const parse = (m: string) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? `${m}-01` : null);
export async function generateMetadata({ params }: Props): Promise<Metadata> { const m = parse((await params).month); return { title: m ? monthLabel(m) : "Month" }; }

export default async function PastMonth({ params }: Props) {
  const month = parse((await params).month);
  if (!month) notFound();
  const user = await requireUser(), current = monthKey(now(), user.tz), range = monthBounds(month, user.tz);
  const [months, entries, count, shots, events] = await Promise.all([monthHistory(user.id), listEntries(user.id, { range, ascending: true, limit: 30 }), countEntries(user.id, { range }), listScreenshots(user.id, { month: range, status: ["library"], limit: 60 }), monthEvents(user.id, month, user.tz)]);
  const row = months.find((m) => m.month === month), main = headline(row), outcome = outcomeOf(row, month, current);
  const [game] = main ? await db.select().from(games).where(eq(games.id, main.gameId)) : [];
  const before = addMonths(month, -1), after = addMonths(month, 1), slug = (m: string) => `/month/${m.slice(0, 7)}`;
  return <div style={game ? accentVars(game.accent) : undefined}>
    {game && <Backdrop game={game} />}
    <div className="relative">
      <nav aria-label="Months" className="mb-10 flex justify-between"><LinkButton href={slug(before)} tone="quiet" small className="-ml-3">{monthLabel(before)}</LinkButton>{after <= current && <LinkButton href={after === current ? "/month" : slug(after)} tone="quiet" small className="-mr-3">{monthLabel(after)}</LinkButton>}</nav>
      <header className="flex flex-wrap items-end gap-8">{main && game && <Cover game={game} sizes="12rem" className="w-32 sm:w-44" eager />}<div className="min-w-0 flex-1 basis-72"><p className="text-text/85">{row?.theme ?? "Game of the Month"}</p><h1 className="title mt-1">{monthLabel(month)}</h1><p className="mt-2 text-lg">{main ? <><Link href={`/games/${main.gameId}`} className="font-semibold hover:text-accent">{main.title}</Link>, {OUTCOME_LABEL[outcome].toLowerCase()}</> : month > current ? "Still to come." : row ? "No game was chosen this month." : "Gamebound was not keeping track yet."}</p>
        <Facts className="mt-6" items={[...(main?.minutes ? [["Played that month", formatMinutes(main.minutes)]] : []), ...(main?.rating != null ? [["Your rating", `${main.rating}/10`]] : []), ["Journal entries", count], ["Screenshots", shots.length === 60 ? "60+" : shots.length]] as [string, React.ReactNode][]} /></div></header>
      {row && row.attempts.length > 0 && (row.attempts.length > 1 || row.attempts[0].status !== "completed") && <Section title="The month's games"><AttemptList attempts={row.attempts} tz={user.tz} /></Section>}
      <div className="mt-14 grid gap-x-16 gap-y-14 lg:grid-cols-[3fr_2fr]"><Section title="Journal" action={count > 30 && <Link className="link text-sm" href={`/journal?month=${month.slice(0, 7)}`}>All {count}</Link>}>{entries.length ? <div className="divide-y">{entries.map((e) => <EntryRow key={e.entry.id} item={e} tz={user.tz} compact />)}</div> : <Empty title="Nothing written" action={month <= current && <LinkButton href={`/journal/new?date=${month}${main ? `&game=${main.gameId}` : ""}`}>Write about it now</LinkButton>}>It is never too late to look back.</Empty>}</Section>
        <Section title="Day by day">{events.length ? <DayEvents events={events} /> : <p className="text-muted">No sessions, entries or completions were recorded.</p>}</Section></div>
      {shots.length > 0 && <Section title={plural(shots.length, "screenshot")} className="!mt-14"><Lightbox shots={shots.map(({ s, gameTitle }) => ({ id: s.id, width: s.width, height: s.height, caption: s.caption ?? gameTitle ?? "", name: s.originalFilename, spoiler: s.spoiler }))} /></Section>}
    </div></div>;
}
