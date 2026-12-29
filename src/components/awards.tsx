"use client";
import { Award, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { editCategory, nominate, removeNomination } from "@/app/actions/play";
import { Confirm, Dialog } from "./dialog";
import { Cover, shotUrl } from "./game";
import { GamePicker, type PickedGame } from "./pickers";
import { Button, Field, Note, Section, cx } from "./ui";
import { useAction } from "./use-action";

type Kind = "game" | "moment" | "screenshot";
export type Nomination = { id: string; gameId: string | null; gameTitle: string | null; coverUrl: string | null; accent: string | null; screenshotId: string | null; entryId: string | null; entryTitle: string | null; result: "nominee" | "runner_up" | "winner"; note: string | null };
export type Category = { id: string; name: string; kind: Kind; archived: boolean; nominations: Nomination[] };
type Common = { year: number; ideas: { id: string; title: string; rating: number | null }[]; shots: { id: string; caption: string | null }[]; entries: { id: string; title: string }[] };
const RESULT = { winner: "Winner", runner_up: "Runner-up", nominee: "Nominee" };

export function Awards({ categories, ...common }: { categories: Category[] } & Common) {
  const [edit, setEdit] = useState<{ c: Category; n?: Nomination } | null>(null), won = categories.filter((c) => c.nominations.some((n) => n.result === "winner")), open = categories.filter((c) => !won.includes(c));
  return <>
    {won.length > 0 && <ul className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">{won.map((c) => { const w = c.nominations.find((n) => n.result === "winner")!; return <li key={c.id} className="flex flex-col"><p className="mb-3 flex items-center gap-2 font-book text-lg font-semibold"><Award size={20} aria-hidden className="text-accent" />{c.name}</p><Picture n={w} big /><p className="mt-3 text-xl leading-snug font-semibold">{w.gameId ? <Link href={`/games/${w.gameId}`} className="hover:text-accent">{w.gameTitle}</Link> : w.note}</p>{w.note && w.gameId && <p className="mt-1 font-book text-muted">{w.note}</p>}{w.entryId && <Link href={`/journal/${w.entryId}`} className="link mt-1 text-sm">{w.entryTitle ?? "The entry about it"}</Link>}<Others c={c} skip={w.id} onEdit={(n) => setEdit({ c, n })} /><div className="mt-2 -ml-3"><Button small tone="quiet" onClick={() => setEdit({ c, n: w })}>Edit winner</Button><Button small tone="quiet" onClick={() => setEdit({ c })}>Nominate another</Button></div></li>; })}</ul>}
    {open.length > 0 && <Section title={won.length ? "Still to decide" : "Categories"} className={won.length ? "!mt-16" : ""}><ul className="divide-y border-y">{open.map((c) => <li key={c.id} className="py-4"><div className="flex items-center justify-between gap-4"><p className="font-semibold">{c.name}</p><Button small onClick={() => setEdit({ c })}><Plus size={16} aria-hidden />Nominate</Button></div><Others c={c} onEdit={(n) => setEdit({ c, n })} /></li>)}</ul></Section>}
    <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit?.c.name ?? ""} wide>{edit && <Nominate {...edit} {...common} done={() => setEdit(null)} />}</Dialog></>;
}
function Picture({ n, big }: { n: Nomination; big?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (n.screenshotId) return <img src={shotUrl(n.screenshotId, big ? 960 : 320)} alt="" className={cx("rounded-md bg-raised object-cover", big ? "aspect-video w-full" : "h-12 w-20")} />;
  return n.gameId ? <Cover game={{ id: n.gameId, title: n.gameTitle ?? "", coverUrl: n.coverUrl, accent: n.accent }} sizes={big ? "14rem" : "3rem"} className={big ? "w-44" : "w-8"} /> : null;
}
const Others = ({ c, skip, onEdit }: { c: Category; skip?: string; onEdit: (n: Nomination) => void }) => { const list = c.nominations.filter((n) => n.id !== skip); return list.length ? <ul className="mt-3 space-y-2">{list.map((n) => <li key={n.id}><button type="button" onClick={() => onEdit(n)} className="flex items-center gap-3 text-left hover:text-accent"><Picture n={n} /><span>{n.gameTitle ?? n.note ?? "Screenshot"}<span className="hint block">{RESULT[n.result]}</span></span></button></li>)}</ul> : null; };

function Nominate({ c, n, year, ideas, shots, entries, done }: { c: Category; n?: Nomination; done: () => void } & Common) {
  const [game, setGame] = useState<PickedGame | null>(n?.gameId ? { id: n.gameId, title: n.gameTitle ?? "" } : null), [shot, setShot] = useState(n?.screenshotId ?? null), [result, setResult] = useState<string>(n?.result ?? "nominee"), a = useAction(nominate, { onDone: done });
  return <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); a.run({ id: n?.id, categoryId: c.id, year, gameId: game?.id ?? null, screenshotId: shot, entryId: String(d.get("entry") ?? "") || null, result, note: String(d.get("note") ?? "") }); }}>
    {c.kind !== "screenshot" && <GamePicker value={game} onChange={setGame} label={c.kind === "moment" ? "Game (optional)" : "Game"} />}
    {!game && c.kind === "game" && ideas.length > 0 && <div><p className="hint mb-2">Played or rated in {year}</p><div className="flex flex-wrap gap-2">{ideas.map((g) => <Button key={g.id} small onClick={() => setGame(g)}>{g.title}{g.rating !== null && <span className="text-muted">{g.rating}</span>}</Button>)}</div></div>}
    <fieldset><legend className="mb-2 text-sm font-semibold">Result</legend><div className="flex flex-wrap gap-2">{Object.entries(RESULT).reverse().map(([k, l]) => <Button key={k} small className="min-h-11" tone={result === k ? "primary" : "plain"} aria-pressed={result === k} onClick={() => setResult(k)}>{l}</Button>)}</div>{result === "winner" && c.nominations.some((x) => x.result === "winner" && x.id !== n?.id) && <p className="hint mt-2">The current winner becomes the runner-up.</p>}</fieldset>
    <Field label={c.kind === "moment" ? "The moment" : "Why?"}><textarea name="note" rows={3} className="field" defaultValue={n?.note ?? ""} /></Field>
    {shots.length > 0 && <fieldset><legend className="mb-2 text-sm font-semibold">Screenshot</legend><div className="grid max-h-60 grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-5">{shots.map((s) => <button key={s.id} type="button" aria-pressed={shot === s.id} aria-label={s.caption ?? "Screenshot"} onClick={() => setShot(shot === s.id ? null : s.id)} className={cx("overflow-hidden rounded-sm", shot === s.id && "outline-3 outline-accent")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shotUrl(s.id, 320)} alt="" loading="lazy" className="aspect-video w-full bg-raised object-cover" /></button>)}</div></fieldset>}
    {entries.length > 0 && <Field label="Journal entry"><select name="entry" className="field" defaultValue={n?.entryId ?? ""}><option value="">None</option>{entries.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></Field>}
    {a.error && <Note tone="error">{a.error.text}</Note>}
    <div className="flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={a.pending}>Save</Button><Button tone="quiet" onClick={done}>Cancel</Button>{n && <span className="ml-auto"><Confirm label="Remove" tone="quiet" title="Remove this nomination?" body="Only the nomination goes. The game and everything about it stay." confirm="Remove" action={removeNomination} input={n.id} onDone={done} /></span>}</div></form>;
}
export function Categories({ categories }: { categories: { id: string; name: string; kind: Kind; archived: boolean }[] }) {
  const [open, setOpen] = useState(false), a = useAction(editCategory);
  return <><Button tone="quiet" onClick={() => setOpen(true)}>Edit categories</Button><Dialog open={open} onClose={() => setOpen(false)} title="Award categories"><p className="hint mb-4">A hidden category is not offered again. Years that used it still show it.</p>{a.error && <Note tone="error" className="mb-3">{a.error.text}</Note>}
    <ul className="divide-y border-y">{categories.map((c) => <li key={c.id}><form className="flex items-center gap-2 py-2" onSubmit={(e) => { e.preventDefault(); a.run({ ...c, name: String(new FormData(e.currentTarget).get("name")) }); }}><input name="name" aria-label={`Name of ${c.name}`} className={cx("field", c.archived && "opacity-55")} defaultValue={c.name} required onBlur={(e) => e.target.value !== c.name && e.target.value && a.run({ ...c, name: e.target.value })} /><Button small tone="quiet" disabled={a.pending} onClick={() => a.run({ ...c, archived: !c.archived })}>{c.archived ? "Show" : "Hide"}</Button></form></li>)}</ul>
    <form className="mt-5 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, d = new FormData(f); a.run({ name: String(d.get("name")), kind: String(d.get("kind")), archived: false }); f.reset(); }}><Field label="New category" className="flex-1"><input name="name" className="field" required maxLength={80} /></Field><Field label="Awarded to"><select name="kind" className="field"><option value="game">A game</option><option value="moment">A moment</option><option value="screenshot">A screenshot</option></select></Field><Button type="submit" disabled={a.pending}>Add</Button></form></Dialog></>;
}
