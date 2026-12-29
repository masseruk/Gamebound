"use client";
import { EyeOff, Heart } from "lucide-react";
import { useState } from "react";
import { deleteShots, editShots } from "@/app/actions/journal";
import { plural } from "@/lib/format";
import { Confirm, Dialog } from "./dialog";
import { shotUrl } from "./game";
import { GamePicker, type PickedGame } from "./pickers";
import { Button, Check, Field, Note, cx } from "./ui";
import { useAction } from "./use-action";

export type GridShot = { id: string; width: number; height: number; caption: string; name: string; spoiler: boolean; favourite: boolean; inbox: boolean; date: string; input: string; gameId: string | null; gameTitle: string | null; reason: string | null };
const Forever = ({ ids, name, onDone, small }: { ids: string[]; name: string; onDone: () => void; small?: boolean }) => <Confirm label="Delete for good" tone="danger" small={small} title={`Delete ${name} for good?`} body="The original picture is erased from the server and cannot be brought back, except from a backup. To only clear it from your inbox, use Dismiss instead. Copies on your PC are never touched." confirm="Delete for good" action={deleteShots} input={ids} onDone={onDone} />;

/** Pictures in rows, with selection for tidying up and a dialog for one picture's details. */
export function ShotGrid({ shots, inbox }: { shots: GridShot[]; inbox?: boolean }) {
  const [picked, setPicked] = useState<Set<string>>(new Set()), [selecting, setSelecting] = useState(!!inbox), [open, setOpen] = useState<GridShot | null>(null), [move, setMove] = useState(false), [to, setTo] = useState<PickedGame | null>(null);
  const clear = () => setPicked(new Set()), a = useAction(editShots, { onDone: () => { clear(); setMove(false); setTo(null); } }), ids = [...picked], none = !ids.length || a.pending;
  const flip = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  return <div>
    <div className="mb-3 flex min-h-11 flex-wrap items-center gap-2">
      {selecting ? <><Button small tone="quiet" onClick={() => setPicked(picked.size === shots.length ? new Set() : new Set(shots.map((s) => s.id)))}>{picked.size === shots.length ? "Select none" : `Select all ${shots.length}`}</Button>
        {inbox && <><Button small tone="primary" disabled={none} onClick={() => a.run({ ids, status: "library" })}>Keep</Button><Button small disabled={none} onClick={() => a.run({ ids, status: "dismissed" })}>Dismiss</Button></>}<Button small disabled={none} onClick={() => setMove(true)}>{inbox ? "Change game" : "Move to a game"}</Button>{ids.length > 0 && <Forever ids={ids} name={plural(ids.length, "screenshot")} onDone={clear} small />}<span className="hint tabular-nums" aria-live="polite">{ids.length ? `${ids.length} selected` : ""}</span></> : null}
      {!inbox && <Button small tone="quiet" className="ml-auto" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); clear(); }}>{selecting ? "Stop selecting" : "Select several"}</Button>}{a.error && <Note tone="error">{a.error.text}</Note>}</div>
    <ul className="flex flex-wrap gap-2">{shots.map((s) => { const r = s.width / s.height; return <li key={s.id} className={cx("relative", picked.has(s.id) && "rounded-md outline-2 outline-offset-1 outline-accent")} style={{ flexGrow: r * 10, flexBasis: `${r * 150}px`, maxWidth: `${r * 300}px` }}>
      <button type="button" onClick={() => (selecting && !inbox ? flip(s.id) : setOpen(s))} className="relative block w-full overflow-hidden rounded-md bg-raised" style={{ aspectRatio: r }} aria-label={`${selecting && !inbox ? "Select" : "Open"} ${s.caption || s.name}, ${s.date}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={shotUrl(s.id, 640)} srcSet={`${shotUrl(s.id, 320)} 320w, ${shotUrl(s.id, 640)} 640w`} sizes="(max-width: 40rem) 60vw, 22rem" alt="" loading="lazy" decoding="async" className={cx("size-full object-cover", s.spoiler && "blur-xl")} />
        <span className="absolute right-2 bottom-2 flex gap-1.5">{s.favourite && <Heart size={18} aria-label="Favourite" className="fill-accent text-accent" />}{s.spoiler && <EyeOff size={18} aria-label="Spoiler" />}</span></button>
      {selecting && <label className="absolute top-1 left-1 grid size-11 place-items-center rounded-md bg-ground/85"><input type="checkbox" className="check" checked={picked.has(s.id)} onChange={() => flip(s.id)} aria-label={`Select ${s.caption || s.name}, ${s.date}`} /></label>}</li>; })}</ul>
    <Dialog open={move} onClose={() => setMove(false)} title={`Move ${plural(ids.length, "screenshot")}`}><div className="min-h-80 space-y-5"><GamePicker value={to} onChange={setTo} /><div className="flex flex-wrap gap-2"><Button tone="primary" disabled={!to || a.pending} onClick={() => a.run({ ids, gameId: to!.id })}>Move here</Button><Button disabled={a.pending} onClick={() => a.run({ ids, gameId: null })}>Belongs to no game</Button></div>{a.error && <Note tone="error">{a.error.text}</Note>}</div></Dialog>
    <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.caption || open?.name || ""} wide>{open && <ShotDetails key={open.id} shot={open} done={() => setOpen(null)} />}</Dialog></div>;
}
function ShotDetails({ shot: s, done }: { shot: GridShot; done: () => void }) {
  const [game, setGame] = useState<PickedGame | null>(s.gameId ? { id: s.gameId, title: s.gameTitle ?? "This game" } : null), a = useAction(editShots, { onDone: done }), out = useAction(editShots, { onDone: done });
  return <form onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget), at = String(d.get("at")); a.run({ ids: [s.id], caption: String(d.get("caption")) || null, favourite: d.get("favourite") === "on", spoiler: d.get("spoiler") === "on", gameId: game?.id ?? null, ...(at !== s.input ? { capturedAt: at } : {}), ...(s.inbox ? { status: "library" } : {}) }); }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <a href={shotUrl(s.id)} target="_blank" rel="noopener"><img src={shotUrl(s.id, 1280)} alt={s.caption} className="max-h-[55vh] w-full rounded-md bg-ground object-contain" style={{ aspectRatio: s.width / s.height }} /></a><p className="hint mt-2">{s.name}, {s.width} × {s.height}, taken {s.date}{s.reason && !s.reason.startsWith("Chosen") ? `. Matched by: ${s.reason.toLowerCase()}` : ""}</p>
    <div className="mt-5 grid gap-5 sm:grid-cols-2"><Field label="Caption"><input name="caption" className="field" maxLength={500} defaultValue={s.caption} /></Field><Field label="Taken"><input type="datetime-local" name="at" className="field" defaultValue={s.input} required /></Field><GamePicker value={game} onChange={setGame} /><div><Check name="favourite" label="Favourite" defaultChecked={s.favourite} /><Check name="spoiler" label="Contains a spoiler" defaultChecked={s.spoiler} /></div></div>
    {(a.error || out.error) && <Note tone="error" className="mt-4">{(a.error ?? out.error)!.text}</Note>}
    <div className="mt-6 flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={a.pending}>{s.inbox ? "Save and keep" : "Save"}</Button>{s.inbox && <Button disabled={out.pending} onClick={() => out.run({ ids: [s.id], status: "dismissed" })}>Dismiss</Button>}<Button tone="quiet" onClick={done}>Cancel</Button><span className="ml-auto"><Forever ids={[s.id]} name="this screenshot" onDone={done} /></span></div></form>;
}
