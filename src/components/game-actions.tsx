"use client";
import { MoreHorizontal, Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { abandonGame, closeMonth, rerollShortlist } from "@/app/actions/month";
import { beginTimer, complete, correctPlaytime, removeSession, saveSession, track } from "@/app/actions/play";
import { ABANDON_REASONS, COMPLETION_LABEL } from "@/lib/labels";
import { formatMinutes, plural } from "@/lib/format";
import { ActionButton, Confirm, Dialog } from "./dialog";
import { Cover } from "./game";
import { DurationField } from "./pickers";
import { Button, Check, Facts, Field, LinkButton, Note } from "./ui";
import { useAction } from "./use-action";

type Look = { tone?: "primary" | "plain" | "quiet" | "danger"; small?: boolean; className?: string };
export type SessionRow = { id: string; endedAt: string; minutes: number; platform: string | null; notes: string | null; platformCounted: boolean };

/** Times are typed as start plus length, which is how people remember a session. */
export function SessionDialog({ gameId, platforms, automatic, now, session, label = "Record a session", ...look }: { gameId: string; platforms: string[]; automatic: boolean; now: string; session?: SessionRow; label?: string } & Look) {
  const [open, setOpen] = useState(false), a = useAction(saveSession, { onDone: () => setOpen(false) }), del = useAction(removeSession, { onDone: () => setOpen(false) });
  const span = session?.minutes ?? 60;
  const [minutes, setMinutes] = useState<number | null>(span);
  return <><Button {...look} onClick={() => { a.clear(); setMinutes(span); setOpen(true); }}>{label}</Button>
    <Dialog open={open} onClose={() => setOpen(false)} title={session ? "Edit session" : "Record a session"}><form className="space-y-5" onSubmit={(e) => {
      e.preventDefault(); const d = new FormData(e.currentTarget);
      a.run({ id: session?.id, gameId, endedAt: String(d.get("end")), minutes: minutes ?? 0, platform: String(d.get("platform") ?? ""), notes: String(d.get("notes") ?? ""), platformCounted: d.get("counted") === "on" });
    }}>
      <DurationField label="How long did you play?" value={minutes} onChange={setMinutes} />
      <Field label="Finished at"><input type="datetime-local" name="end" className="field max-w-64" defaultValue={session?.endedAt ?? now} max={now} required /></Field>
      {platforms.length > 0 && <Field label="Platform"><select name="platform" className="field max-w-64" defaultValue={session?.platform ?? platforms[0]}>{[...new Set([...(session?.platform ? [session.platform] : []), ...platforms])].map((p) => <option key={p}>{p}</option>)}</select></Field>}
      <Field label="Notes"><textarea name="notes" rows={3} className="field" defaultValue={session?.notes ?? ""} maxLength={2000} /></Field>
      <Check name="counted" label="Steam or another platform already counts this time" hint="Leave this ticked for a game played through Steam, so the time is not added twice." defaultChecked={session ? session.platformCounted : automatic} />
      {(a.error || del.error) && <Note tone="error">{(a.error ?? del.error)!.text}</Note>}
      <div className="flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={a.pending || !minutes}>Save session</Button><Button tone="quiet" onClick={() => setOpen(false)}>Cancel</Button>{session && <Button tone="danger" className="ml-auto" disabled={del.pending} onClick={() => del.run(session.id)}>Delete</Button>}</div>
    </form></Dialog></>;
}
export const TimerButton = ({ gameId, ...look }: { gameId: string } & Look) => <ActionButton action={beginTimer} input={gameId} {...look}><Timer size={18} aria-hidden />Start timer</ActionButton>;

export function CompleteDialog({ gameId, title, minutes, now, monthly, label = "Mark as completed", ...look }: { gameId: string; title: string; minutes: number; now: string; monthly: boolean; label?: string } & Look) {
  const [open, setOpen] = useState(false), [time, setTime] = useState<number | null>(minutes || null), [done, setDone] = useState<{ playthroughId: string; coins: number | null; balance: number | null } | null>(null);
  const a = useAction(complete, { onDone: setDone, refresh: false }), router = useRouter();
  // The page is refreshed only once this is dismissed: a finished month no longer shows this button, which would take the message with it.
  useEffect(() => (done ? () => router.refresh() : undefined), [done, router]);
  const close = () => { setOpen(false); setDone(null); };
  return <><Button {...look} onClick={() => { setTime(minutes || null); a.clear(); setOpen(true); }}>{label}</Button>
    <Dialog open={open} onClose={close} title={done ? "Finished" : `Finish ${title}`}>{done ? <div className="animate-rise">
      <p className="title">{title}</p><p className="mt-3 text-lg">{done.coins === null ? "Another one for the shelf." : "Your Game of the Month is complete."}</p>
      {done.coins !== null && <p className="mt-1 text-muted">{done.coins ? `You earned ${plural(done.coins, "coin")} and now have ${done.balance}.` : `You already hold the most coins you can: ${done.balance}.`}</p>}
      <p className="mt-6">While it is fresh, would you like to write about it? Both are optional and can wait.</p>
      <div className="mt-4 flex flex-wrap gap-2"><LinkButton tone="primary" href={`/journal/new?game=${gameId}`}>Write a final entry</LinkButton><LinkButton href={`/games/${gameId}/review?playthrough=${done.playthroughId}`}>Rate and review</LinkButton><Button tone="quiet" onClick={close}>Not now</Button></div></div>
      : <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); a.run({ gameId, type: String(d.get("type")), completedAt: String(d.get("at")), playtimeMinutes: time, note: String(d.get("note") ?? "") }); }}>
        <fieldset><legend className="mb-1 text-sm font-semibold">What did you finish?</legend>{Object.entries(COMPLETION_LABEL).map(([k, l], i) => <label key={k} className="flex min-h-11 items-center gap-3"><input type="radio" name="type" value={k} defaultChecked={i === 0} className="check" />{l}</label>)}</fieldset>
        <Field label="Finished on"><input type="datetime-local" name="at" className="field max-w-64" defaultValue={now} max={now} required /></Field>
        <DurationField label="Final playtime" value={time} onChange={setTime} hint={minutes ? "Filled in from what is recorded. Change it if it is wrong." : "Leave empty if you do not know."} />
        <Field label="Note"><textarea name="note" rows={2} className="field" maxLength={2000} /></Field>
        {monthly && <Note>This completes your Game of the Month. It cannot be undone, and the next draw opens on the first of next month.</Note>}
        {a.error && <Note tone="error">{a.error.text}</Note>}
        <div className="flex gap-2"><Button type="submit" tone="primary" disabled={a.pending}>{a.pending ? "Saving" : "Mark as completed"}</Button><Button tone="quiet" onClick={() => setOpen(false)}>Cancel</Button></div></form>}</Dialog></>;
}
export function PlaytimeDialog({ gameId, minutes }: { gameId: string; minutes: number }) {
  const [open, setOpen] = useState(false), [v, setV] = useState<number | null>(minutes), a = useAction(correctPlaytime, { onDone: () => setOpen(false) });
  return <><Button small tone="quiet" onClick={() => { setV(minutes); setOpen(true); }}>Correct the total</Button><Dialog open={open} onClose={() => setOpen(false)} title="Correct the playtime"><form className="space-y-5" onSubmit={(e) => { e.preventDefault(); a.run({ gameId, minutes: v ?? 0, reason: String(new FormData(e.currentTarget).get("reason") ?? "") }); }}><DurationField label="Total time played" value={v} onChange={setV} hint="The difference is recorded as a correction. What the platform reported is kept, and new time keeps adding up." /><Field label="Reason"><input name="reason" className="field" maxLength={300} placeholder="Left running overnight" /></Field>{a.error && <Note tone="error">{a.error.text}</Note>}<Button type="submit" tone="primary" disabled={a.pending}>Save</Button></form></Dialog></>;
}
export function TrackButtons({ gameId, live, played, small }: { gameId: string; live: "playing" | "paused" | null; played: boolean; small?: boolean }) {
  if (!live) return <ActionButton action={track} input={{ gameId, status: "playing" }} small={small}>{played ? "Play again" : "Start playing"}</ActionButton>;
  return <ActionButton action={track} input={{ gameId, status: live === "playing" ? "paused" : "playing" }} small={small} tone="quiet">{live === "playing" ? "Pause" : "Resume"}</ActionButton>;
}

type MenuProps = { attemptId: string; game: { id: string; title: string; coverUrl: string | null; accent: string | null }; reroll: { allowed: boolean; reason: string | null; needsConfirmation: boolean; deadline: string | null }; played: { minutes: number; estimated: boolean; entries: number }; balance: number; cost: number };
/** Kept behind a menu on purpose: these are for second thoughts, not for passing clicks. */
export function MonthMenu({ attemptId, game, reroll, played, balance, cost }: MenuProps) {
  const [open, setOpen] = useState(false), [view, setView] = useState<"menu" | "abandon" | "stop">("menu"), [sure, setSure] = useState(false);
  const ab = useAction(abandonGame, { onDone: () => setOpen(false) }), st = useAction(closeMonth, { onDone: () => setOpen(false) }), left = balance - cost, busy = ab.pending || st.pending, error = ab.error ?? st.error;
  const start = () => { setView("menu"); setSure(false); ab.clear(); st.clear(); setOpen(true); };
  return <><Button tone="quiet" onClick={start} aria-haspopup="dialog"><MoreHorizontal size={20} aria-hidden />Change of heart</Button>
    <Dialog open={open} onClose={() => setOpen(false)} title={view === "menu" ? "Not the right game?" : view === "abandon" ? `Abandon ${game.title}?` : "Stop for this month?"}>
      {view === "menu" ? <ul className="space-y-6">
        <li><h3 className="font-semibold">Free reroll</h3><p className="hint mt-1">{reroll.allowed ? `Draw a new shortlist at no cost. One a month${reroll.deadline ? `, available until ${reroll.deadline}` : ""}.` : reroll.reason}</p>
          {reroll.allowed && (reroll.needsConfirmation ? <div className="mt-2"><Check label="I have barely played it" hint="This game does not report playtime, so Gamebound takes your word for it." checked={sure} onChange={(e) => setSure(e.target.checked)} />{sure && <Confirm label="Use the free reroll" small title="Use this month's free reroll?" body={`${game.title} goes back into the pool and a new shortlist is drawn.`} confirm="Draw again" action={rerollShortlist} input={{ confirmedBarelyPlayed: true }} onDone={() => setOpen(false)} />}</div>
            : <div className="mt-3"><Confirm label="Use the free reroll" small title="Use this month's free reroll?" body={`${game.title} goes back into the pool and a new shortlist is drawn.`} confirm="Draw again" action={rerollShortlist} input={{}} onDone={() => setOpen(false)} /></div>)}</li>
        <li><h3 className="font-semibold">Abandon it for {plural(cost, "coin")}</h3><p className="hint mt-1">{left >= 0 ? `You have ${balance}. You can then draw a replacement this month.` : `You have ${balance}, so this is not possible yet. Finishing a Game of the Month earns coins.`}</p><Button small className="mt-3" disabled={left < 0} onClick={() => setView("abandon")}>See what happens</Button></li>
        <li><h3 className="font-semibold">Stop for this month</h3><p className="hint mt-1">Costs nothing. The next game waits until next month.</p><Button small className="mt-3" onClick={() => setView("stop")}>See what happens</Button></li></ul>
      : <form onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget), v = { reason: String(d.get("reason")) || null, note: String(d.get("note") ?? "") }; if (view === "abandon") ab.run({ attemptId, ...v }); else st.run(v); }}>
        <div className="flex gap-5"><Cover game={game} sizes="6rem" className="w-24 shrink-0" /><Facts className="gap-y-3" items={[["Played", `${played.estimated ? "About " : ""}${formatMinutes(played.minutes)}`], ["Journal entries", played.entries], ...(view === "abandon" ? [["Coins now", balance], ["Cost", cost], ["Coins after", left]] as [string, number][] : [])]} /></div>
        <ul className="mt-5 list-disc space-y-1 pl-5 text-muted">{view === "abandon" ? <><li>You can draw a replacement for this month straight away.</li><li>{game.title} will not be offered again.</li><li>Your journal, screenshots, playtime and achievements stay.</li><li>Your free reroll is not refilled.</li></> : <><li>This month&apos;s challenge closes and is kept in your history.</li><li>No replacement can be drawn until next month.</li><li>{game.title} stays in Now Playing, so you can carry on with it.</li><li>No coins are spent.</li></>}</ul>
        <div className="mt-5 space-y-4"><Field label="Reason (optional)"><select name="reason" className="field"><option value="">Prefer not to say</option>{Object.entries(ABANDON_REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field><Field label="Anything to remember about it?"><textarea name="note" rows={2} className="field" maxLength={2000} /></Field></div>
        {error && <Note tone="error" className="mt-4">{error.text}</Note>}
        <div className="mt-6 flex flex-wrap gap-2"><Button type="submit" tone="danger" disabled={busy}>{busy ? "Working" : view === "abandon" ? `Abandon and pay ${plural(cost, "coin")}` : "Stop for this month"}</Button><Button tone="quiet" onClick={() => setView("menu")}>Back</Button></div></form>}
    </Dialog></>;
}
