import type { Metadata } from "next";
import Link from "next/link";
import { EntryRow } from "@/components/entry-row";
import { JournalFilters } from "@/components/journal-filters";
import { Empty, LinkButton, PageHeader, cx } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { plural } from "@/lib/format";
import { isUuid } from "@/lib/body";
import { monthBounds, monthLabel, yearBounds } from "@/lib/time";
import { archive, countEntries, journalTags, listDeleted, listDrafts, listEntries, type JournalQuery } from "@/modules/journal/service";
import { db } from "@/db";
import { games } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Journal" };
const SIZE = 20;
type Search = { q?: string; tag?: string; month?: string; year?: string; game?: string; scope?: string; pictures?: string; page?: string; order?: string };
export default async function Journal({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams, user = await requireUser(), page = Math.max(1, Number(s.page) || 1);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(s.month ?? "") ? `${s.month}-01` : null, year = /^\d{4}$/.test(s.year ?? "") ? Number(s.year) : null;
  const f: JournalQuery = { q: s.q, tag: isUuid(s.tag) ? s.tag : undefined, gameId: isUuid(s.game) ? s.game : undefined, scope: s.scope === "monthly" || s.scope === "ordinary" ? s.scope : undefined, withScreenshots: s.pictures === "1", range: month ? monthBounds(month, user.tz) : year ? yearBounds(year, user.tz) : null };
  const [entries, total, months, tags, drafts, deleted, [game]] = await Promise.all([listEntries(user.id, { ...f, limit: SIZE, offset: (page - 1) * SIZE, ascending: s.order === "oldest" }), countEntries(user.id, f), archive(user.id, user.tz), journalTags(user.id), listDrafts(user.id), listDeleted(user.id), f.gameId ? db.select({ title: games.title }).from(games).where(and(eq(games.id, f.gameId), eq(games.userId, user.id))) : []]);
  const link = (p: Partial<Search>) => { const q = new URLSearchParams(Object.entries({ ...s, page: undefined, ...p }).filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1])); return `/journal${q.size ? `?${q}` : ""}`; };
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))], filtered = !!(s.q || s.tag || s.game || s.scope || s.pictures || month || year), pages = Math.ceil(total / SIZE);
  const heading = month ? monthLabel(month) : year ? String(year) : game ? `On ${game.title}` : "Journal";
  return <><PageHeader title={heading} intro={filtered ? `${plural(total, "entry", "entries")}` : undefined}>{(drafts.length > 0 || deleted.length > 0) && <LinkButton href="/journal/drafts">{drafts.length ? plural(drafts.length, "draft") : "Recently deleted"}</LinkButton>}<LinkButton href={`/journal/new${f.gameId ? `?game=${f.gameId}` : ""}`} tone="primary">Write an entry</LinkButton></PageHeader>
    <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_15rem]"><div className="order-last min-w-0 lg:order-none">{(months.length > 0 || filtered) && <JournalFilters q={s.q ?? ""} tag={s.tag ?? ""} scope={s.scope ?? ""} pictures={s.pictures === "1"} order={s.order ?? ""} tags={tags} keep={{ month: s.month, year: s.year, game: s.game }} filtered={filtered} />}
      {entries.length ? <div className="divide-y">{entries.map((e) => <EntryRow key={e.entry.id} item={e} tz={user.tz} />)}</div> : filtered ? <Empty title="Nothing found" action={<LinkButton href="/journal">See every entry</LinkButton>}>Try other words or fewer filters.</Empty> : <Empty title="Your journal is empty" action={<LinkButton href="/journal/new" tone="primary">Write the first entry</LinkButton>}>Write after a session, at the end of a game, or about something you played years ago.</Empty>}
      {pages > 1 && <nav aria-label="Pages" className="mt-8 flex items-center justify-between border-t pt-5">{page > 1 ? <LinkButton href={link({ page: String(page - 1) })}>{s.order === "oldest" ? "Earlier" : "Newer"}</LinkButton> : <span />}<span className="hint">Page {page} of {pages}</span>{page < pages ? <LinkButton href={link({ page: String(page + 1) })}>{s.order === "oldest" ? "Later" : "Older"}</LinkButton> : <span />}</nav>}</div>
      {months.length > 0 && <nav aria-label="Archive"><details className="lg:hidden"><summary className="btn btn-plain">Browse by month</summary><Archive years={years} months={months} at={s.month ?? s.year ?? ""} link={link} /></details><div className="hidden lg:block"><h2 className="heading">Archive</h2><Archive years={years} months={months} at={s.month ?? s.year ?? ""} link={link} /></div></nav>}</div></>;
}
const Archive = ({ years, months, at, link }: { years: string[]; months: { month: string; n: number }[]; at: string; link: (p: Partial<Search>) => string }) => <ul className="mt-3 space-y-4">{years.map((y) => <li key={y}><Link href={link({ year: y, month: undefined })} aria-current={at === y ? "page" : undefined} className={cx("font-book text-lg font-semibold hover:text-accent", at === y && "text-accent")}>{y}</Link><ul>{months.filter((m) => m.month.startsWith(y)).map((m) => { const k = m.month.slice(0, 7); return <li key={k}><Link href={link({ month: k, year: undefined })} aria-current={at === k ? "page" : undefined} className={cx("flex min-h-9 items-center justify-between hover:text-text", at === k ? "font-semibold text-accent" : "text-muted")}>{monthLabel(m.month, "LLLL")}<span className="text-sm tabular-nums">{m.n}</span></Link></li>; })}</ul></li>)}</ul>;
