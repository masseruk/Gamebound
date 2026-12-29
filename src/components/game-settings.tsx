"use client";
import { useState } from "react";
import { addCopy, collect, exclude, removeCopy, replaceTags, separate, setHistory, setStatus, updateGame } from "@/app/actions/library";
import { removeCompletion } from "@/app/actions/play";
import { STATUS_KEYS, STATUS_LABEL } from "@/lib/labels";
import { Confirm, DialogButton } from "./dialog";
import { TagInput } from "./pickers";
import { Button, Check, Field, Note, Section, cx } from "./ui";
import { useAction } from "./use-action";

export const DeleteCompletion = ({ id }: { id: string }) => <Confirm label="Remove" small tone="quiet" title="Remove this completion?" body="Use this if it was recorded by mistake. A monthly result and its coins stay as they were." confirm="Remove" action={removeCompletion} input={id} />;
type G = { id: string; title: string; status: string; history: string; excluded: boolean; hideMemories: boolean; notes: string };
export function GameSettings({ game, historyNote, tags, collections, mine }: { game: G; historyNote: string; tags: string[]; collections: { id: string; name: string }[]; mine: string[] }) {
  const status = useAction(setStatus), history = useAction(setHistory), ex = useAction(exclude), up = useAction(updateGame), note = useAction(updateGame, { success: "Saved." }), tag = useAction(replaceTags), col = useAction(collect), [t, setT] = useState(tags), [n, setN] = useState(game.notes);
  const error = [status, history, ex, up, note, tag, col].find((a) => a.error)?.error;
  return <>
    <Section title="Your record"><div className="space-y-5">{error && <Note tone="error">{error.text}</Note>}
      <div className="grid gap-5 sm:grid-cols-2"><Field label="Status"><select className="field" value={game.status} disabled={status.pending} onChange={(e) => status.run({ ids: [game.id], status: e.target.value })}>{STATUS_KEYS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></Field>
        <Field label="Play history" hint={historyNote}><select className="field" value={game.history} disabled={history.pending} onChange={(e) => history.run({ ids: [game.id], history: e.target.value })}><option value="unplayed">Never played</option><option value="played">Played</option><option value="unknown">Not known</option></select></Field></div>
      <Check label="Keep out of the monthly draw" checked={game.excluded} disabled={ex.pending} onChange={(e) => ex.run({ ids: [game.id], excluded: e.target.checked })} />
      <Check label="Hide from memories" hint="Nothing about it appears in On this day." checked={game.hideMemories} disabled={up.pending} onChange={(e) => up.run({ gameId: game.id, hideMemories: e.target.checked })} />
      <TagInput label="Tags" value={t} onChange={(v) => { setT(v); tag.run({ gameId: game.id, tags: v }); }} />
      <fieldset><legend className="mb-1 text-sm font-semibold">Collections</legend>{collections.length ? collections.map((c) => <Check key={c.id} label={c.name} className="!py-1.5" checked={mine.includes(c.id)} disabled={col.pending} onChange={(e) => col.run({ collectionId: c.id, ids: [game.id], member: e.target.checked })} />) : <p className="hint">You have none yet.</p>}</fieldset>
      <form onSubmit={(e) => { e.preventDefault(); note.run({ gameId: game.id, notes: n }); }}><Field label="Notes" hint="Only for you. Not part of the journal."><textarea rows={4} className="field" value={n} onChange={(e) => { setN(e.target.value); note.clear(); }} /></Field>{(n !== game.notes || note.done) && <span className="mt-2 flex items-center gap-3"><Button type="submit" small disabled={note.pending || n === game.notes}>Save notes</Button>{note.done && <Note tone="good">{note.done}</Note>}</span>}</form></div></Section></>;
}
type Copy = { id: string; store: string; manual: boolean; platform: string; title: string; owned: boolean; detail: string };
export function Copies({ gameId, copies, preferred }: { gameId: string; copies: Copy[]; preferred: string | null }) {
  const [platform, setPlatform] = useState(""), add = useAction(addCopy), pref = useAction(updateGame);
  return <Section title="Copies you own"><ul className="divide-y border-y">{copies.map((c) => <li key={c.id} className="py-3"><p className={cx(!c.owned && "text-muted")}><span className="font-semibold">{c.platform}</span>, {c.store}{!c.owned && ", no longer owned"}{preferred === c.id && copies.length > 1 && <span className="text-accent"> (the one you play)</span>}</p><p className="hint">{c.title}. {c.detail}</p>
    <div className="mt-1 -ml-3 flex flex-wrap">{copies.length > 1 && preferred !== c.id && c.owned && <Button small tone="quiet" disabled={pref.pending} onClick={() => pref.run({ gameId, preferredOwnershipId: c.id })}>I play this one</Button>}{copies.length > 1 && <Confirm label="Separate" small tone="quiet" title="Separate this copy?" body="It becomes a game of its own, with the playtime and achievements imported for it. Your journal, reviews and history stay here. The two will not be joined again automatically." confirm="Separate" action={separate} input={c.id} />}{c.manual && <Confirm label="Remove" small tone="quiet" title="Remove this copy?" body="The game and everything you recorded stay. If it was the only copy, the game counts as no longer owned." confirm="Remove" action={removeCopy} input={c.id} />}</div></li>)}</ul>
    <div className="mt-3 -ml-3"><DialogButton label="Add a copy" small tone="quiet" title="Add a copy">{(close) => <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); add.run({ gameId, platform }); setPlatform(""); close(); }}><Field label="Platform"><input className="field" required autoFocus value={platform} onChange={(e) => setPlatform(e.target.value)} placeholder="GameCube" /></Field><Button type="submit" tone="primary">Add</Button></form>}</DialogButton></div>{(add.error || pref.error) && <Note tone="error">{(add.error ?? pref.error)!.text}</Note>}</Section>;
}
