import Link from "next/link";
import { getCurrent, abandonSummary, poolPreview, rerollStatus } from "@/modules/challenge/service";
import { emptyFilters } from "@/modules/challenge/types";
import { coinsEarned, getBalance } from "@/modules/coins/service";
import { listEntries } from "@/modules/journal/service";
import { headline, outcomeOf } from "@/modules/calendar/service";
import { cardsFor } from "@/modules/library/service";
import type { MonthRow } from "@/modules/stats/service";
import { achievementCounts, gamePlaytime, hasAutomaticPlaytime } from "@/modules/tracking/playtime";
import { runningTimer } from "@/modules/tracking/service";
import { now } from "@/lib/clock";
import { formatMinutes, plural } from "@/lib/format";
import { OUTCOME_LABEL } from "@/lib/labels";
import { addMonths, daysRemaining, formatDate, monthBounds, monthLabel, toLocalInput } from "@/lib/time";
import type { SessionUser } from "@/lib/session";
import { Backdrop, Cover } from "./game";
import { CompleteDialog, MonthMenu, SessionDialog, TimerButton } from "./game-actions";
import { Facts, LinkButton, Meter } from "./ui";
import { UploadButton } from "./upload";

/** The top of Home and of the month page. What it shows follows the state of the month. */
export async function MonthHero({ user, months, on }: { user: SessionUser; months: MonthRow[]; on: "home" | "month" }) {
  const prefs = { timezone: user.tz, settings: user.settings };
  const month = await getCurrent(user.id, prefs), { challenge, theme, current } = month, name = monthLabel(challenge.month, "LLLL"), at = now();
  const balance = await getBalance(user.id), next = monthLabel(addMonths(challenge.month, 1), "LLLL");
  const days = daysRemaining(challenge.month, at, user.tz);

  if (!current) {
    const open = challenge.state !== "CLOSED", ready = challenge.state === "SHORTLIST_GENERATED", replacement = challenge.state === "REPLACEMENT_AVAILABLE";
    const pool = open && !ready ? (await poolPreview(user.id, prefs, emptyFilters())).count : null;
    const last = addMonths(challenge.month, -1), row = months.find((m) => m.month === last), was = headline(row);
    return <section className="relative -mx-4 -mt-6 px-4 pt-16 pb-12 sm:-mx-8 sm:px-8 lg:-mx-12 lg:-mt-10 lg:px-12 lg:pt-28" aria-labelledby="hero">
      <div aria-hidden className="absolute inset-0" style={{ background: "radial-gradient(90% 120% at 85% 0%, var(--accent-deep), transparent 70%)" }} />
      <div className="relative max-w-3xl"><p className="text-muted">{monthLabel(challenge.month)}{theme && open ? `: ${theme.name}` : ""}</p>
        <h1 id="hero" className="title mt-2 !text-[clamp(2.2rem,1.4rem+3.4vw,4rem)]">{!open ? `${name} is closed` : ready ? "Your shortlist is waiting" : replacement ? "Draw a replacement" : `What will ${name} be?`}</h1>
        <p className="mt-4 max-w-[52ch] text-lg text-muted">{!open ? `The next draw opens in ${plural(days, "day")}, on the first of ${next}.` : ready ? "Your games have been drawn. Pick the one you will finish this month." : replacement ? "The last one did not work out. Draw again and choose another for the rest of the month." : "Draw a few games you have never played, and choose one to finish before the month is out."}</p>
        {open && on === "home" && <LinkButton href="/month" tone="primary" className="mt-7 !min-h-12 !px-6 !text-base">{ready ? "See the shortlist" : "Start the draw"}</LinkButton>}
        <Facts className="mt-10" items={[...(pool !== null ? [["Games in the pool", pool.toLocaleString("en-GB")]] : []), ["Coins", balance], ...(open ? [["Left this month", plural(days, "day")]] : []), ...(row ? [[monthLabel(last, "LLLL"), <Link key="l" className="link" href={`/month/${last.slice(0, 7)}`}>{was ? `${was.title}, ${OUTCOME_LABEL[outcomeOf(row, last, challenge.month)].toLowerCase()}` : "Skipped"}</Link>]] : [])] as [string, React.ReactNode][]} /></div></section>;
  }

  const { attempt, game } = current, active = attempt.status === "active", finished = attempt.status === "completed";
  const range = { start: attempt.selectedAt, end: new Date(at.getTime() + 60_000) };
  const [time, total, counts, [latest], reroll, summary, [card], automatic, timer] = await Promise.all([gamePlaytime(user.id, game.id, range), gamePlaytime(user.id, game.id), achievementCounts([game.id]), listEntries(user.id, { gameId: game.id, limit: 1 }), rerollStatus(challenge, prefs), abandonSummary(attempt), cardsFor(user.id, [game.id]), hasAutomaticPlaytime(game.id), runningTimer(user.id)]);
  const ach = counts.get(game.id), input = toLocalInput(at, user.tz), bounds = monthBounds(challenge.month, user.tz), through = (at.getTime() - bounds.start.getTime()) / (bounds.end.getTime() - bounds.start.getTime());
  const earned = finished ? await coinsEarned(attempt.id) : 0;
  return <section aria-labelledby="hero" className="relative pt-10 sm:pt-24 lg:pt-40">
    <div className="absolute inset-x-[-1rem] -top-6 bottom-0 sm:inset-x-[-2rem] lg:inset-x-[-3rem] lg:-top-10"><Backdrop game={game} tall /></div>
    <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:gap-10">
      <Link href={`/games/${game.id}`} tabIndex={-1} aria-hidden className="block w-36 shrink-0 sm:w-52 lg:w-60"><Cover game={game} sizes="(max-width: 40rem) 9rem, 15rem" eager className="shadow-[0_12px_40px_rgb(0_0_0/.55)]" /></Link>
      <div className="min-w-0 flex-1"><p className="text-text/85">{finished ? `Finished on ${formatDate(attempt.endedAt!, user.tz, "d LLLL")}` : active ? `${name}'s game${attempt.theme ? `, for ${attempt.theme.name}` : ""}` : `${name} is closed`}</p>
        <h1 id="hero" className="title mt-1 !text-[clamp(2.1rem,1.3rem+3.4vw,4rem)]"><Link href={`/games/${game.id}`}>{game.title}</Link></h1>
        <div className="mt-5 max-w-md">{active ? <><Meter value={through} label={`${name} so far`} /><p className="mt-2 text-sm">{days === 1 ? "Last day" : `${plural(days, "day")} left`}</p></> : <p className="text-lg">The next draw opens in {plural(days, "day")}, on the first of {next}.</p>}</div>
        <Facts className="mt-6" items={([[active ? "Played this month" : "Played for the challenge", `${!finished && time.estimated ? "About " : ""}${formatMinutes(finished ? attempt.challengeMinutes ?? 0 : time.minutes)}`], ...(finished ? [["Final playtime", formatMinutes(attempt.finalPlaytimeMinutes)]] : []), ...(ach ? [["Achievements", `${ach.unlocked} of ${ach.total}`]] : []), ...(card?.rating != null ? [["Your rating", `${card.rating}/10`]] : []), ...(finished ? [["Earned", plural(earned, "coin")]] : []), ["Coins", balance]] as [string, React.ReactNode][])} />
      </div>
    </div>
    <div className="relative mt-8 flex flex-wrap gap-2">
      <LinkButton href={`/journal/new?game=${game.id}`} tone="primary">Write an entry</LinkButton><UploadButton gameId={game.id} />
      {active && <SessionDialog gameId={game.id} platforms={card?.platforms ?? []} automatic={automatic} now={input} />}{active && !timer && <TimerButton gameId={game.id} />}
      {active && <CompleteDialog gameId={game.id} title={game.title} minutes={total.minutes} now={input} monthly />}
      {finished && card?.rating == null && <LinkButton href={`/games/${game.id}/review`}>Rate and review</LinkButton>}
      <LinkButton href={`/games/${game.id}`} tone="quiet">View game</LinkButton>
      {active && <MonthMenu attemptId={attempt.id} game={game} balance={balance} cost={user.settings.economy.abandonCost} played={summary} reroll={{ allowed: reroll.allowed, reason: reroll.reason, needsConfirmation: reroll.needsConfirmation, deadline: reroll.deadline && formatDate(reroll.deadline, user.tz, "d LLLL, HH:mm") }} />}
    </div>
    {latest && <Link href={`/journal/${latest.entry.id}`} className="relative mt-9 block max-w-2xl border-l-2 border-accent pl-5"><span className="hint">Latest entry, {formatDate(latest.entry.entryAt, user.tz, "d LLLL")}</span><span className="mt-1 block font-book text-lg font-semibold">{latest.entry.title ?? "Untitled"}</span><span className="mt-1 line-clamp-2 block font-book text-muted">{latest.entry.contentText}</span></Link>}
  </section>;
}
