import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { Awards, Categories } from "@/components/awards";
import { LinkButton, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { awardCategories } from "@/db/schema";
import { now } from "@/lib/clock";
import { requireUser } from "@/lib/session";
import { monthKey, yearBounds, yearOf } from "@/lib/time";
import { awardsForYear, awardYears, suggestNominees } from "@/modules/awards/service";
import { listEntries } from "@/modules/journal/service";
import { listScreenshots } from "@/modules/screenshots/service";
import { activeYears } from "@/modules/stats/service";

export const metadata: Metadata = { title: "Awards" };
export default async function AwardsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireUser(), s = await searchParams, current = yearOf(monthKey(now(), user.tz)), year = /^\d{4}$/.test(s.year ?? "") ? Number(s.year) : current, range = yearBounds(year, user.tz);
  const [categories, all, ideas, shots, entries, played, awarded] = await Promise.all([awardsForYear(user.id, year), db.select().from(awardCategories).where(eq(awardCategories.userId, user.id)).orderBy(awardCategories.sort, awardCategories.name), suggestNominees(user.id, year, user.tz), listScreenshots(user.id, { status: ["library"], month: range, limit: 60 }), listEntries(user.id, { range, limit: 100 }), activeYears(user.id, user.tz), awardYears(user.id)]);
  const years = [...new Set([current, ...played, ...awarded])].sort((a, b) => b - a);
  return <><PageHeader title={`Your ${year} awards`} intro="You are the whole jury. Gamebound may suggest nominees from what you played, but never picks a winner."><Categories categories={all.map(({ id, name, kind, archived }) => ({ id, name, kind, archived }))} /></PageHeader>
    {years.length > 1 && <nav aria-label="Years" className="mb-10 flex flex-wrap gap-2">{years.map((y) => <LinkButton key={y} small className="min-h-11" tone={y === year ? "primary" : "plain"} aria-current={y === year ? "page" : undefined} href={`/awards?year=${y}`}>{y}</LinkButton>)}</nav>}
    <Awards key={year} year={year} ideas={ideas} shots={shots.map(({ s: x }) => ({ id: x.id, caption: x.caption }))} entries={entries.map((e) => ({ id: e.entry.id, title: e.entry.title ?? e.gameTitle ?? "Untitled" }))}
      categories={categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind, archived: c.archived, nominations: c.nominations.map(({ n, ...g }) => ({ id: n.id, gameId: n.gameId, screenshotId: n.screenshotId, entryId: n.entryId, result: n.result, note: n.note, ...g })) }))} /></>;
}
