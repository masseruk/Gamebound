import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { AchievementGrid } from "@/components/achievement-grid";
import { EntryRow } from "@/components/entry-row";
import { accentVars, Backdrop, Cover } from "@/components/game";
import { CompleteDialog, PlaytimeDialog, SessionDialog, TimerButton, TrackButtons } from "@/components/game-actions";
import { GameSettings, Copies, DeleteCompletion } from "@/components/game-settings";
import { ShotGrid } from "@/components/shot-grid";
import { ReviewView } from "@/components/review-view";
import { Empty, Facts, LinkButton, Meter, Section, Tabs, cx } from "@/components/ui";
import { UploadButton } from "@/components/upload";
import { db } from "@/db";
import { collectionGames, collections, completions, gameOwnership, games, gameTags, gamingSessions, monthlyAttempts, monthlyChallenges, playthroughs, tags, type Game } from "@/db/schema";
import { now } from "@/lib/clock";
import { formatHours, formatMinutes } from "@/lib/format";
import { COMPLETION_LABEL, HISTORY_LABEL, KIND_LABEL, STATUS_LABEL, STOREFRONT_LABEL } from "@/lib/labels";
import { isUuid } from "@/lib/body";
import { gridShots } from "@/lib/shots";
import { requireUser, type SessionUser } from "@/lib/session";
import { formatDate, monthBounds, monthKey, monthLabel, toLocalInput } from "@/lib/time";
import { gameAchievements } from "@/modules/achievements/service";
import { explainEligibility } from "@/modules/challenge/eligibility";
import { countEntries, listEntries } from "@/modules/journal/service";
import { gameReviews } from "@/modules/reviews/service";
import { countScreenshots, listScreenshots } from "@/modules/screenshots/service";
import { gamePlaytime, hasAutomaticPlaytime } from "@/modules/tracking/playtime";
import { livePlaythrough, runningTimer } from "@/modules/tracking/service";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; page?: string }> };
const load = async (userId: string, id: string) => (isUuid(id) ? (await db.select().from(games).where(and(eq(games.id, id), eq(games.userId, userId))))[0] : undefined);
export async function generateMetadata({ params }: Props): Promise<Metadata> { const u = await requireUser(); return { title: (await load(u.id, (await params).id))?.title ?? "Game" }; }

export default async function GamePage({ params, searchParams }: Props) {
  const user = await requireUser(), { id } = await params, { tab = "overview" } = await searchParams, game = await load(user.id, id);
  if (!game) notFound();
  if (game.deletedAt) return <Empty title={`${game.title} was merged into another game`} action={<LinkButton href={`/library?q=${encodeURIComponent(game.title)}`}>Find it in the library</LinkButton>}>Everything recorded here moved with it.</Empty>;
  const [own, time, live, automatic, timer, ach, entryCount, shotCount, sessionCount, revs, [active]] = await Promise.all([
    db.select().from(gameOwnership).where(eq(gameOwnership.gameId, id)).orderBy(gameOwnership.firstSeenAt), gamePlaytime(user.id, id), livePlaythrough(id), hasAutomaticPlaytime(id), runningTimer(user.id), gameAchievements(id), countEntries(user.id, { gameId: id }), countScreenshots(user.id, undefined, id), db.$count(gamingSessions, eq(gamingSessions.gameId, id)), gameReviews(id),
    db.select({ id: monthlyAttempts.id }).from(monthlyAttempts).where(and(eq(monthlyAttempts.gameId, id), eq(monthlyAttempts.status, "active")))]);
  const platforms = [...new Set(own.filter((o) => o.status === "owned").map((o) => o.platform))], input = toLocalInput(now(), user.tz), unlocked = ach.filter((a) => a.unlocked).length, rating = revs.find((r) => r.review.overall !== null)?.review.overall;
  const stores = [...new Set(own.filter((o) => o.status === "owned").map((o) => STOREFRONT_LABEL[o.storefront]))];
  const href = (t: string) => `/games/${id}${t === "overview" ? "" : `?tab=${t}`}`;
  return <div style={accentVars(game.accent)}>
    <Backdrop game={game} />
    <div className="relative pt-6 sm:pt-20">
      <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:gap-10"><Cover game={game} sizes="(max-width: 40rem) 9rem, 14rem" className="w-36 shrink-0 shadow-[0_12px_40px_rgb(0_0_0/.5)] sm:w-52" eager />
        <div className="min-w-0 flex-1"><p className="text-text/85">{STATUS_LABEL[game.status]}{active ? ", your Game of the Month" : live && live.number > 1 ? `, playthrough ${live.number}` : ""}{game.kind !== "game" ? `. ${KIND_LABEL[game.kind]}` : ""}</p><h1 className="title mt-1 !text-[clamp(2rem,1.3rem+2.8vw,3.4rem)]">{game.title}</h1><p className="mt-2 text-text/85">{[game.releaseDate ? formatDate(new Date(`${game.releaseDate}T12:00:00Z`), "utc") : game.releaseYear, game.developers.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</p>
          <Facts className="mt-6" items={[["Played", formatMinutes(time.minutes)], ...(rating != null ? [["Your rating", `${rating}/10`]] : []), ...(ach.length ? [["Achievements", `${unlocked} of ${ach.length}`]] : []), ...(game.ttbMain ? [["Usually takes", formatHours(game.ttbMain)]] : [])] as [string, React.ReactNode][]} /></div></header>
      <div className="mt-8 mb-10 flex flex-wrap items-start gap-2">
        <LinkButton href={`/journal/new?game=${id}`} tone="primary">Write an entry</LinkButton><TrackButtons gameId={id} live={(live?.status as "playing") ?? null} played={game.playHistory === "played"} /><SessionDialog gameId={id} platforms={platforms} automatic={automatic} now={input} />{!timer && <TimerButton gameId={id} />}
        <UploadButton gameId={id} /><CompleteDialog gameId={id} title={game.title} minutes={time.minutes} now={input} monthly={!!active} /><LinkButton href={`/games/${id}/review`}>{revs.length ? "Edit your review" : "Write a review"}</LinkButton><LinkButton href={`/games/${id}/edit`} tone="quiet">Edit details</LinkButton></div>
      <Tabs label="About this game" current={tab} items={[{ key: "overview", label: "Overview", href: href("overview") }, { key: "journal", label: "Journal", href: href("journal"), count: entryCount }, { key: "screenshots", label: "Screenshots", href: href("screenshots"), count: shotCount }, ...(ach.length ? [{ key: "achievements", label: "Achievements", href: href("achievements"), count: ach.length }] : []), { key: "sessions", label: "Playtime", href: href("sessions"), count: sessionCount }]} />
      {tab === "journal" ? <JournalTab user={user} id={id} /> : tab === "screenshots" ? <ShotsTab user={user} id={id} /> : tab === "achievements" ? <AchievementsTab user={user} id={id} list={ach} /> : tab === "sessions" ? <SessionsTab user={user} id={id} platforms={platforms} automatic={automatic} own={own} input={input} total={time.minutes} />
        : <Overview user={user} game={game} own={own} stores={stores} revs={revs} />}
    </div></div>;
}

async function Overview({ user, game, own, stores, revs }: { user: SessionUser; game: Game; own: (typeof gameOwnership.$inferSelect)[]; stores: string[]; revs: Awaited<ReturnType<typeof gameReviews>> }) {
  const [why, done, plays, months, tagRows, allCollections, mine] = await Promise.all([
    explainEligibility(user.id, game.id, user.settings), db.select().from(completions).where(eq(completions.gameId, game.id)).orderBy(desc(completions.completedAt)), db.select().from(playthroughs).where(eq(playthroughs.gameId, game.id)).orderBy(desc(playthroughs.number)),
    db.select({ a: monthlyAttempts, month: monthlyChallenges.month }).from(monthlyAttempts).innerJoin(monthlyChallenges, eq(monthlyChallenges.id, monthlyAttempts.challengeId)).where(eq(monthlyAttempts.gameId, game.id)).orderBy(desc(monthlyAttempts.selectedAt)),
    db.select({ name: tags.name }).from(gameTags).innerJoin(tags, eq(tags.id, gameTags.tagId)).where(eq(gameTags.gameId, game.id)).orderBy(tags.name), db.select({ id: collections.id, name: collections.name }).from(collections).where(eq(collections.userId, user.id)).orderBy(collections.name), db.select({ id: collectionGames.collectionId }).from(collectionGames).where(eq(collectionGames.gameId, game.id))]);
  const lengths = ([["Main story", game.ttbMain], ["With extras", game.ttbExtra], ["Everything", game.ttbComplete]] as [string, number | null][]).filter(([, m]) => m);
  const facts = ([["Developer", game.developers], ["Publisher", game.publishers], ["Genres", game.genres], ["Setting and mood", game.themes], ["Series", game.franchises], ["Released on", game.platforms], ["You own it on", [...stores]], ["Country", game.countries]] as [string, string[]][]).filter(([, v]) => v.length);
  return <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[3fr_2fr]">
    <div>
      {game.description && <p className="max-w-[66ch] font-book text-lg leading-relaxed whitespace-pre-line">{game.description}</p>}
      <dl className="mt-8 grid gap-x-8 gap-y-4 sm:grid-cols-2">{facts.map(([k, v]) => <div key={k}><dt className="hint">{k}</dt><dd>{v.slice(0, 12).join(", ")}</dd></div>)}{lengths.length > 0 && <div><dt className="hint">Usual length</dt><dd>{lengths.map(([k, m]) => `${k} ${formatHours(m)}`).join(", ")}</dd></div>}</dl>
      {revs.map(({ review, number }) => <Section key={review.id} title={revs.length > 1 && number ? `Review of playthrough ${number}` : "Your review"} action={<Link className="link text-sm" href={`/games/${game.id}/review?review=${review.id}`}>Edit</Link>} className="!mt-14"><ReviewView review={review} userId={user.id} /></Section>)}
      {(plays.length > 0 || done.length > 0 || months.length > 0) && <Section title="History with this game" className="!mt-14"><ul className="divide-y border-y">
        {months.filter(({ a }) => a.status !== "rerolled").map(({ a, month }) => <li key={a.id} className="py-3"><Link href={`/month/${month.slice(0, 7)}`} className="font-semibold hover:text-accent">Game of the Month, {monthLabel(month)}</Link><p className="hint">{{ active: "Being played now", completed: "Completed", abandoned: "Abandoned", stopped: "Stopped", unfinished: "Not finished before the month ended", rerolled: "" }[a.status]}{a.challengeMinutes ? `, ${formatMinutes(a.challengeMinutes)} played` : ""}</p></li>)}
        {done.map((c) => <li key={c.id} className="flex items-start justify-between gap-4 py-3"><div><p className="font-semibold">{COMPLETION_LABEL[c.type]}</p><p className="hint">Finished on {formatDate(c.completedAt, user.tz)}{c.playtimeMinutes ? ` after ${formatMinutes(c.playtimeMinutes)}` : ""}{c.achievementsTotal ? `, with ${c.achievementsUnlocked} of ${c.achievementsTotal} achievements` : ""}</p>{c.note && <p className="mt-1">{c.note}</p>}</div><DeleteCompletion id={c.id} /></li>)}
        {plays.map((p) => <li key={p.id} className="py-3"><p>Playthrough {p.number}{p.platform ? ` on ${p.platform}` : ""}</p><p className="hint">{formatDate(p.startedAt, user.tz)} to {p.endedAt ? formatDate(p.endedAt, user.tz) : "now"}, {{ playing: "playing", paused: "paused", completed: "completed", abandoned: "abandoned" }[p.status]}</p></li>)}</ul></Section>}
    </div>
    <div>
      <Section title="Monthly draw"><p>{why.eligible ? "This game can be drawn." : "This game will not be drawn."}</p>{!why.eligible && <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">{why.reasons.map((r) => <li key={r.code}>{r.message}</li>)}</ul>}</Section>
      <GameSettings game={{ id: game.id, title: game.title, status: game.status, history: game.playHistory, excluded: game.challengeExcluded, hideMemories: game.hideMemories, notes: game.notes ?? "" }} historyNote={`${HISTORY_LABEL[game.playHistory]}. ${game.playHistorySource === "manual" ? "You said so." : game.playHistory === "unknown" ? "No library says either way." : "Worked out from your libraries."}`} tags={tagRows.map((t) => t.name)} collections={allCollections} mine={mine.map((m) => m.id)} />
      <Copies gameId={game.id} preferred={game.preferredOwnershipId} copies={own.map((o) => ({ id: o.id, store: STOREFRONT_LABEL[o.storefront], manual: o.storefront === "manual", platform: o.platform, title: o.title, owned: o.status === "owned", detail: [o.region, o.revision, o.playtimeMinutes !== null ? formatMinutes(o.playtimeMinutes) : "playtime not reported"].filter(Boolean).join(", ") }))} />
    </div></div>;
}
async function JournalTab({ user, id }: { user: SessionUser; id: string }) {
  const entries = await listEntries(user.id, { gameId: id, limit: 100 });
  return entries.length ? <div className="max-w-4xl divide-y">{entries.map((e) => <EntryRow key={e.entry.id} item={e} tz={user.tz} />)}</div> : <Empty title="Nothing written yet" action={<LinkButton href={`/journal/new?game=${id}`} tone="primary">Write an entry</LinkButton>}>You can also look back on it years from now.</Empty>;
}
async function ShotsTab({ user, id }: { user: SessionUser; id: string }) {
  const rows = await listScreenshots(user.id, { gameId: id, limit: 200 });
  return rows.length ? <ShotGrid shots={gridShots(rows, user.tz)} /> : <Empty title="No screenshots yet" action={<UploadButton gameId={id} tone="primary" />}>Add your own, or let the Windows companion or a watched folder collect them.</Empty>;
}
async function AchievementsTab({ user, id, list }: { user: SessionUser; id: string; list: Awaited<ReturnType<typeof gameAchievements>> }) {
  const attempts = await db.select().from(monthlyAttempts).where(and(eq(monthlyAttempts.gameId, id), ne(monthlyAttempts.status, "rerolled"))), unlocked = list.filter((a) => a.unlocked).length;
  const during = new Set(list.filter((a) => a.unlockedAt && attempts.some((t) => a.unlockedAt! >= t.selectedAt && (!t.endedAt || a.unlockedAt! < t.endedAt))).map((a) => a.id)), recent = now().getTime() - 30 * 86_400_000;
  if (!list.length) return <Empty title="No achievements">Nothing has been reported for this game. Steam games fill in after the next synchronisation.</Empty>;
  return <><div className="mb-8 max-w-xl"><p className="mb-2">{unlocked} of {list.length} unlocked, {Math.round((unlocked / list.length) * 100)}%</p><Meter value={unlocked / list.length} label="Achievements unlocked" /><p className="hint mt-2">This is separate from finishing the game, which only you decide.</p></div>
    <AchievementGrid monthly={attempts.length > 0} items={list.map((a) => ({ id: a.id, name: a.name, description: a.description, icon: a.unlocked ? a.iconUrl : a.iconLockedUrl ?? a.iconUrl, hidden: a.hidden, unlocked: a.unlocked, percent: a.globalPercent, recent: !!a.unlockedAt && a.unlockedAt.getTime() > recent, during: during.has(a.id), date: a.unlockedAt ? `${a.unlockEstimated ? "Noticed" : "Unlocked"} ${formatDate(a.unlockedAt, user.tz)}` : a.unlocked ? "Unlocked, date not known" : null }))} /></>;
}
async function SessionsTab({ user, id, platforms, automatic, own, input, total }: { user: SessionUser; id: string; platforms: string[]; automatic: boolean; own: (typeof gameOwnership.$inferSelect)[]; input: string; total: number }) {
  const month = monthKey(now(), user.tz), [first] = await db.select().from(playthroughs).where(eq(playthroughs.gameId, id)).orderBy(playthroughs.startedAt).limit(1), attempts = await db.select().from(monthlyAttempts).where(and(eq(monthlyAttempts.gameId, id), inArray(monthlyAttempts.status, ["active", "completed", "abandoned", "stopped", "unfinished"])));
  const end = new Date(now().getTime() + 60_000);
  const [rows, thisMonth, since, ...during] = await Promise.all([db.select().from(gamingSessions).where(eq(gamingSessions.gameId, id)).orderBy(desc(gamingSessions.startedAt)).limit(200), gamePlaytime(user.id, id, monthBounds(month, user.tz)), first ? gamePlaytime(user.id, id, { start: first.startedAt, end }) : null, ...attempts.map((a) => gamePlaytime(user.id, id, { start: a.selectedAt, end: a.endedAt ?? end }))]);
  const ended = rows.filter((r) => r.endedAt), about = (p: { minutes: number; estimated: boolean }) => `${p.estimated ? "About " : ""}${formatMinutes(p.minutes)}`, avg = ended.length ? ended.reduce((n, r) => n + (r.minutes ?? 0), 0) / ended.length : null;
  return <><Facts items={[["In total", formatMinutes(total)], ...(since ? [["Since you started tracking", about(since)]] : []), ["This month", about(thisMonth)], ...(during.length ? [["During the challenge", about({ minutes: during.reduce((n, d) => n + d.minutes, 0), estimated: during.some((d) => d.estimated) })]] : []), ["Sessions", ended.length], ...(avg ? [["Usual session", formatMinutes(Math.round(avg))]] : [])] as [string, React.ReactNode][]} />
    <div className="mt-3 -ml-3"><PlaytimeDialog gameId={id} minutes={total} /></div>
    <p className="hint mt-3 max-w-[70ch]">{automatic ? `${own.filter((o) => o.playtimeMinutes !== null).map((o) => `${STOREFRONT_LABEL[o.storefront]} reports ${formatMinutes(o.playtimeMinutes)}`).join(". ")}. Figures marked "about" come from changes between syncs, so they can be off by a day. Sessions the platform already counts are not added again.` : "No library reports playtime for this game, so it comes from the sessions you record."}</p>
    <Section title="Sessions" action={<SessionDialog gameId={id} platforms={platforms} automatic={automatic} now={input} small />}>{ended.length ? <ul className="max-w-3xl divide-y border-y">{ended.map((s) => <li key={s.id} className="flex items-start justify-between gap-4 py-3"><div><p>{formatDate(s.startedAt, user.tz, "ccc d LLLL yyyy, HH:mm")} to {formatDate(s.endedAt!, user.tz, "HH:mm")}</p><p className="hint">{[s.platform, s.platformCounted && "counted by the platform", s.source === "timer" && "timed"].filter(Boolean).join(", ")}</p>{s.notes && <p className="mt-1">{s.notes}</p>}</div><span className={cx("flex items-center gap-2 font-semibold tabular-nums")}>{formatMinutes(s.minutes)}<SessionDialog label="Edit" small tone="quiet" gameId={id} platforms={platforms} automatic={automatic} now={input} session={{ id: s.id, endedAt: toLocalInput(s.endedAt!, user.tz), minutes: s.minutes ?? 0, platform: s.platform, notes: s.notes, platformCounted: s.platformCounted }} /></span></li>)}</ul> : <p className="text-muted">None recorded yet.</p>}</Section></>;
}
