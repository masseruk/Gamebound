import type { Metadata } from "next";
import { MemoryItem } from "@/components/memory";
import { Button, Empty, LinkButton, PageHeader } from "@/components/ui";
import { now } from "@/lib/clock";
import { requireUser } from "@/lib/session";
import { dayKey } from "@/lib/time";
import { memoriesFor } from "@/modules/memories/service";
import { DateTime } from "luxon";

export const metadata: Metadata = { title: "On this day" };
export default async function Memories({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const user = await requireUser(), s = await searchParams, today = dayKey(now(), user.tz), given = DateTime.fromISO(s.day ?? "", { zone: "utc" }), day = given.isValid ? given.toISODate()! : today, d = DateTime.fromISO(day, { zone: "utc" }), list = await memoriesFor(user.id, day, user.tz), href = (n: number) => `/memories?day=${d.plus({ days: n }).toISODate()}`;
  return <><PageHeader title={day === today ? "On this day" : d.setLocale("en-GB").toFormat("d LLLL")} intro="What you were playing, finishing and writing on this date in earlier years."><LinkButton href={href(-1)} tone="quiet">The day before</LinkButton>{day !== today && <LinkButton href="/memories" tone="quiet">Today</LinkButton>}<LinkButton href={href(1)} tone="quiet">The day after</LinkButton></PageHeader>
    <form className="mb-10 flex flex-wrap items-end gap-2"><label className="text-sm">Another date<input type="date" name="day" className="field" defaultValue={day} required /></label><Button type="submit">Go</Button></form>
    {list.length ? <ul className="max-w-3xl space-y-10">{list.map((m, i) => <li key={i}><MemoryItem m={m} year={d.year} day={day} /></li>)}</ul> : <Empty title="No memories for this date yet" action={<LinkButton href="/journal/new">Make one for next year</LinkButton>}>Anything you record today will be here a year from now.</Empty>}</>;
}
