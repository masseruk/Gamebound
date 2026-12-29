import type { Metadata } from "next";
import Link from "next/link";
import { DayEvents, eventText } from "@/components/day-events";
import { Cover } from "@/components/game";
import { SpineShelf } from "@/components/spines";
import { LinkButton, PageHeader, Section, Tabs, cx } from "@/components/ui";
import { now } from "@/lib/clock";
import { formatHours, plural } from "@/lib/format";
import { OUTCOME_LABEL } from "@/lib/labels";
import { spinesFor } from "@/lib/months";
import { requireUser } from "@/lib/session";
import { addMonths, dayKey, monthKey, monthLabel, yearOf } from "@/lib/time";
import { headline, monthCounts, monthEvents, outcomeOf } from "@/modules/calendar/service";
import { monthHistory } from "@/modules/stats/service";
import { DateTime } from "luxon";

export const metadata: Metadata = { title: "Calendar" };
export default async function Calendar({ searchParams }: { searchParams: Promise<{ view?: string; year?: string; month?: string }> }) {
  const user = await requireUser(), s = await searchParams, current = monthKey(now(), user.tz), view = s.view === "month" || s.view === "years" ? s.view : "year";
  const year = /^\d{4}$/.test(s.year ?? "") ? Number(s.year) : yearOf(current), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(s.month ?? "") ? `${s.month}-01` : current;
  const months = await monthHistory(user.id), counts = await monthCounts(user.id, user.tz);
  const tracked = months[0]?.month ?? current, firstYear = Math.min(yearOf(tracked), ...[...counts.entries.keys(), ...counts.screenshots.keys()].map(yearOf));
  const years = Array.from({ length: yearOf(current) - firstYear + 1 }, (_, i) => yearOf(current) - i);
  return <><PageHeader title={view === "month" ? monthLabel(month) : view === "years" ? "Every year" : String(year)}>
    {view === "year" && <>{year > firstYear && <LinkButton href={`/calendar?year=${year - 1}`} tone="quiet">{year - 1}</LinkButton>}{year < yearOf(current) + 1 && <LinkButton href={`/calendar?year=${year + 1}`} tone="quiet">{year + 1}</LinkButton>}</>}
    {view === "month" && <><LinkButton href={`/calendar?view=month&month=${addMonths(month, -1).slice(0, 7)}`} tone="quiet">{monthLabel(addMonths(month, -1), "LLLL")}</LinkButton><LinkButton href={`/calendar?view=month&month=${addMonths(month, 1).slice(0, 7)}`} tone="quiet">{monthLabel(addMonths(month, 1), "LLLL")}</LinkButton></>}</PageHeader>
    <Tabs label="Calendar view" current={view} items={[{ key: "month", label: "Month", href: `/calendar?view=month${view === "year" && year !== yearOf(current) ? `&month=${year}-01` : ""}` }, { key: "year", label: "Year", href: "/calendar" }, { key: "years", label: "Every year", href: "/calendar?view=years" }]} />
    {view === "year" ? <Year year={year} months={months} counts={counts} current={current} tracked={tracked} /> : view === "years" ? <ol className="space-y-14">{years.map((y) => { const mine = months.filter((m) => yearOf(m.month) === y), done = mine.filter((m) => m.state === "COMPLETED").length; return <li key={y}><Section title={<Link href={`/calendar?year=${y}`} className="hover:text-accent">{y}</Link>} action={<span className="hint">{plural(done, "month")} finished</span>}><SpineShelf spines={spinesFor(y, months, current)} /></Section></li>; })}</ol>
      : <Month month={month} user={user} today={dayKey(now(), user.tz)} />}</>;
}
function Year({ year, months, counts, current, tracked }: { year: number; months: Awaited<ReturnType<typeof monthHistory>>; counts: Awaited<ReturnType<typeof monthCounts>>; current: string; tracked: string }) {
  return <ol className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">{Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, "0")}-01`, row = months.find((x) => x.month === m), a = headline(row), outcome = outcomeOf(row, m, current), before = m < tracked, entries = counts.entries.get(m) ?? 0, shots = counts.screenshots.get(m) ?? 0;
    const body = <><p className="mb-2 flex items-baseline justify-between"><span className={cx("font-book text-lg font-semibold", outcome === "current" && "text-accent")}>{monthLabel(m, "LLLL")}</span></p>
      {a ? <Cover game={{ id: a.gameId, title: a.title, coverUrl: a.coverUrl, accent: a.accent }} sizes="(max-width: 40rem) 45vw, 14rem" className={cx(outcome === "abandoned" && "opacity-55 grayscale", outcome === "unfinished" && "saturate-50", outcome === "current" && "outline-2 outline-offset-2 outline-accent")} /> : <span className="grid aspect-[2/3] place-items-center rounded-md border border-dashed border-line text-sm text-muted">{outcome === "future" ? "" : before ? "Before Gamebound" : outcome === "current" ? "Choose a game" : "Skipped"}</span>}
      {a && <p className="mt-2 leading-snug font-semibold group-hover:text-accent">{a.title}</p>}<p className="hint">{a ? [OUTCOME_LABEL[outcome], a.rating !== null && `${a.rating}/10`, a.minutes && formatHours(a.minutes)].filter(Boolean).join(" · ") : ""}</p>{row?.theme && <p className="hint">{row.theme}</p>}{entries + shots > 0 && <p className="hint">{[entries && plural(entries, "entry", "entries"), shots && plural(shots, "screenshot")].filter(Boolean).join(", ")}</p>}</>;
    return <li key={m}>{outcome === "future" ? <div className="opacity-60">{body}</div> : <Link href={outcome === "current" ? "/month" : `/month/${m.slice(0, 7)}`} className="group block rounded-md">{body}</Link>}</li>;
  })}</ol>;
}
async function Month({ month, user, today }: { month: string; user: Awaited<ReturnType<typeof requireUser>>; today: string }) {
  const events = await monthEvents(user.id, month, user.tz), first = DateTime.fromISO(month, { zone: "utc" }), days = first.daysInMonth!, lead = first.weekday - 1;
  return <><div className="hidden md:block"><div aria-hidden className="grid grid-cols-7 gap-px text-sm text-muted">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} className="px-2 pb-2">{d}</span>)}</div>
    <ol className="grid grid-cols-7 gap-px overflow-hidden rounded-lg bg-line">{Array.from({ length: lead }, (_, i) => <li key={`l${i}`} aria-hidden className="bg-ground" />)}{Array.from({ length: days }, (_, i) => { const d = `${month.slice(0, 8)}${String(i + 1).padStart(2, "0")}`, list = events.filter((e) => e.day === d); return <li key={d} className="min-h-28 bg-surface p-2"><p className={cx("mb-1 text-sm tabular-nums", d === today ? "font-bold text-accent" : "text-muted")}>{i + 1}{d === today && <span className="sr-only">, today</span>}</p><ul className="space-y-1">{list.slice(0, 4).map((e, j) => <li key={j}><Link href={e.href} title={eventText(e)} className={cx("block truncate border-l-2 pl-1.5 text-sm hover:text-accent", e.kind === "completion" ? "border-accent font-semibold" : e.kind === "entry" ? "border-text font-book italic" : "border-edge text-muted")}>{eventText(e)}</Link></li>)}{list.length > 4 && <li className="hint pl-2">{list.length - 4} more</li>}</ul></li>; })}{Array.from({ length: (7 - ((lead + days) % 7)) % 7 }, (_, i) => <li key={`t${i}`} aria-hidden className="bg-ground" />)}</ol></div>
    <div className="md:hidden">{events.length ? <DayEvents events={events} /> : <p className="text-muted">Nothing recorded this month.</p>}</div>
    <p className="mt-6"><LinkButton href={`/month/${month.slice(0, 7)}`}>Open the whole month</LinkButton></p></>;
}
