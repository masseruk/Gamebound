import type { Metadata } from "next";
import Link from "next/link";
import { AchievementCard } from "@/components/achievement-card";
import { SyncProgress } from "@/components/connections";
import { EntryRow } from "@/components/entry-row";
import { GameCard } from "@/components/game";
import { Lightbox } from "@/components/lightbox";
import { MemoryItem } from "@/components/memory";
import { MonthHero } from "@/components/month-hero";
import { SpineShelf } from "@/components/spines";
import { Empty, Facts, LinkButton, Section } from "@/components/ui";
import { now } from "@/lib/clock";
import { formatHours, plural } from "@/lib/format";
import { spinesFor } from "@/lib/months";
import { requireUser } from "@/lib/session";
import { dayKey, monthKey, yearBounds, yearOf } from "@/lib/time";
import { recentUnlocks } from "@/modules/achievements/service";
import { cardsFor } from "@/modules/library/service";
import { listEntries } from "@/modules/journal/service";
import { memoriesFor } from "@/modules/memories/service";
import { listScreenshots } from "@/modules/screenshots/service";
import { monthHistory, personalStats } from "@/modules/stats/service";
import { nowPlaying } from "@/modules/tracking/service";
import { db } from "@/db";
import { gameOwnership } from "@/db/schema";
import { eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Home" };
const More = ({ href, children }: { href: string; children: string }) => <Link href={href} className="link text-sm">{children}</Link>;

export default async function Home() {
  const user = await requireUser(), at = now(), current = monthKey(at, user.tz), year = yearOf(current);
  const [months, playing, entries, shots, unlocks, memories, stats, owned] = await Promise.all([
    monthHistory(user.id), nowPlaying(user.id), listEntries(user.id, { limit: 4 }), listScreenshots(user.id, { status: ["library"], limit: 8 }), recentUnlocks(user.id, 4), memoriesFor(user.id, dayKey(at, user.tz), user.tz), personalStats(user.id, yearBounds(year, user.tz), user.tz), db.$count(gameOwnership, eq(gameOwnership.userId, user.id)),
  ]);
  const others = await cardsFor(user.id, playing.map((p) => p.gameId).slice(0, 8));
  return <>
    <MonthHero user={user} months={months} on="home" />
    <div className="mt-10 max-w-xl"><SyncProgress /></div>
    {!owned && <div className="mt-10"><Empty title="Your library is empty" action={<><LinkButton href="/settings/integrations" tone="primary">Connect a library</LinkButton><LinkButton href="/library/add">Add a game by hand</LinkButton></>}>Gamebound needs some games before it can draw one for you.</Empty></div>}
    <Section title={String(year)} action={<More href="/calendar">All months</More>} className="!mt-16"><SpineShelf spines={spinesFor(year, months, current)} compact />
      <Facts className="mt-6" items={[["Finished", stats.completed], ["Played", formatHours(stats.minutes)], ["Entries written", stats.entries], ...(stats.achievements ? [["Achievements", stats.achievements] as [string, number]] : [])]} /></Section>
    {others.length > 0 && <Section title="Now playing" action={<More href="/playing">See all</More>} className="!mt-16"><ul className="grid grid-cols-3 gap-4 sm:grid-cols-5 lg:grid-cols-8">{others.map((g) => <li key={g.id}><GameCard game={g} sizes="(max-width: 40rem) 30vw, 10rem" /></li>)}</ul></Section>}
    <div className="mt-16 grid gap-x-16 gap-y-14 xl:grid-cols-[3fr_2fr]">
      <Section title="From the journal" action={entries.length > 0 && <More href="/journal">All entries</More>}>{entries.length ? <div className="divide-y">{entries.map((e) => <EntryRow key={e.entry.id} item={e} tz={user.tz} compact />)}</div> : <Empty title="No entries yet" action={<LinkButton href="/journal/new">Write the first one</LinkButton>}>A line after an evening&apos;s play is enough. You will be glad of it in a few years.</Empty>}</Section>
      <div className="space-y-14">
        {memories.length > 0 && <Section title="On this day" action={<More href="/memories">{plural(memories.length, "memory", "memories")}</More>}><ul className="space-y-5">{memories.slice(0, 3).map((m, i) => <li key={i}><MemoryItem m={m} year={year} compact /></li>)}</ul></Section>}
        {unlocks.length > 0 && <Section title="Recently unlocked"><ul className="space-y-3">{unlocks.map(({ a, gameTitle }) => <li key={a.id}><Link href={`/games/${a.gameId}?tab=achievements`} className="block"><AchievementCard a={{ ...a, description: gameTitle }} /></Link></li>)}</ul></Section>}
      </div>
    </div>
    {shots.length > 0 && <Section title="Recent screenshots" action={<More href="/screenshots">All screenshots</More>} className="!mt-16"><Lightbox shots={shots.map(({ s, gameTitle }) => ({ id: s.id, width: s.width, height: s.height, caption: s.caption ?? gameTitle ?? "", name: s.originalFilename, spoiler: s.spoiler }))} /></Section>}
  </>;
}
