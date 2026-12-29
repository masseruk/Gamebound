import type { Metadata } from "next";
import Link from "next/link";
import { AttemptList } from "@/components/attempts";
import { DrawSection } from "@/components/draw-section";
import { MonthHero } from "@/components/month-hero";
import { LinkButton, Section } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getCurrent } from "@/modules/challenge/service";
import { getBalance } from "@/modules/coins/service";
import { monthHistory } from "@/modules/stats/service";

export const metadata: Metadata = { title: "Game of the Month" };
export default async function MonthPage() {
  const user = await requireUser();
  const [{ challenge, theme, current, attempts }, months, balance] = await Promise.all([getCurrent(user.id, { timezone: user.tz, settings: user.settings }), monthHistory(user.id), getBalance(user.id)]);
  const past = attempts.filter((a) => a !== current), open = !current && challenge.state !== "CLOSED", row = months.find((m) => m.month === challenge.month);
  return <>
    <MonthHero user={user} months={months} on="month" />
    {open && <div className="mt-4"><DrawSection user={user} challenge={challenge} theme={theme} /></div>}
    {past.length > 0 && row && <Section title="Earlier this month" className="!mt-14"><AttemptList attempts={row.attempts.filter((a) => a.id !== current?.attempt.id)} tz={user.tz} /></Section>}
    <nav aria-label="Challenge" className="mt-14 flex flex-wrap gap-2 border-t pt-5"><LinkButton href="/month/themes" tone="quiet">Monthly themes</LinkButton><LinkButton href="/month/coins" tone="quiet">Coins: {balance}</LinkButton><LinkButton href="/calendar" tone="quiet">Past months</LinkButton><LinkButton href="/settings/challenge" tone="quiet">Challenge settings</LinkButton></nav>
    {!current && challenge.state === "CLOSED" && <p className="hint mt-6"><Link href="/playing" className="link">Carry on with something you are already playing</Link></p>}
  </>;
}
