"use client";
import { Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { addGame, artFromUrl, editMetadata, linkMetadata, lookUpMetadata, unlockMetadata } from "@/app/actions/library";
import { KIND_LABEL, STATUS_KEYS, STATUS_LABEL } from "@/lib/labels";
import type { GameMetadata } from "@/modules/metadata/types";
import { ActionButton } from "./dialog";
import { DurationField, TagInput } from "./pickers";
import { Button, Field, Note, Section } from "./ui";
import { useAction } from "./use-action";

export type Meta = { title: string; kind: string; description: string | null; releaseDate: string | null; developers: string[]; publishers: string[]; genres: string[]; themes: string[]; franchises: string[]; countries: string[]; singlePlayer: boolean | null; multiplayer: boolean | null; ttbMain: number | null; ttbExtra: number | null; ttbComplete: number | null };
const blank: Meta = { title: "", kind: "game", description: null, releaseDate: null, developers: [], publishers: [], genres: [], themes: [], franchises: [], countries: [], singlePlayer: true, multiplayer: null, ttbMain: null, ttbExtra: null, ttbComplete: null };
type Suggest = { genres: string[]; developers: string[]; publishers: string[]; franchises: string[]; themes: string[] };
const tri = (v: boolean | null) => (v === null ? "" : v ? "yes" : "no"), un = (v: string) => (v === "" ? null : v === "yes");

function Fields({ v, set, suggest }: { v: Meta; set: (p: Partial<Meta>) => void; suggest: Suggest }) {
  return <>
    <Field label="Description"><textarea rows={5} className="field" value={v.description ?? ""} onChange={(e) => set({ description: e.target.value || null })} /></Field>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Release date"><input type="date" className="field" value={v.releaseDate ?? ""} onChange={(e) => set({ releaseDate: e.target.value || null })} /></Field><Field label="Kind" hint="Only full games can be drawn for a month."><select className="field" value={v.kind} onChange={(e) => set({ kind: e.target.value })}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <TagInput label="Genres" hint="Any name will do. A new one becomes a genre of your own." value={v.genres} onChange={(genres) => set({ genres })} suggestions={suggest.genres} /><TagInput label="Setting and mood" value={v.themes} onChange={(themes) => set({ themes })} suggestions={suggest.themes} /><TagInput label="Developers" value={v.developers} onChange={(developers) => set({ developers })} suggestions={suggest.developers} /><TagInput label="Publishers" value={v.publishers} onChange={(publishers) => set({ publishers })} suggestions={suggest.publishers} /><TagInput label="Series" value={v.franchises} onChange={(franchises) => set({ franchises })} suggestions={suggest.franchises} /><TagInput label="Country of the studio" value={v.countries} onChange={(countries) => set({ countries })} />
      <Field label="Single-player"><select className="field" value={tri(v.singlePlayer)} onChange={(e) => set({ singlePlayer: un(e.target.value) })}><option value="">Not known</option><option value="yes">Yes</option><option value="no">No</option></select></Field><Field label="Multiplayer"><select className="field" value={tri(v.multiplayer)} onChange={(e) => set({ multiplayer: un(e.target.value) })}><option value="">Not known</option><option value="yes">Yes</option><option value="no">No</option></select></Field></div>
    <div className="flex flex-wrap gap-x-8 gap-y-5"><DurationField label="Main story" value={v.ttbMain} onChange={(ttbMain) => set({ ttbMain })} /><DurationField label="With extras" value={v.ttbExtra} onChange={(ttbExtra) => set({ ttbExtra })} /><DurationField label="Everything" value={v.ttbComplete} onChange={(ttbComplete) => set({ ttbComplete })} /></div></>;
}

export function AddGame({ platforms, suggest, igdb }: { platforms: string[]; suggest: Suggest; igdb: boolean }) {
  const router = useRouter(), [v, setV] = useState(blank), [platform, setPlatform] = useState(""), [status, setStatus] = useState("unknown"), [link, setLink] = useState<number | null>(null), [looked, setLooked] = useState<string[]>([]);
  const set = (p: Partial<Meta>) => setV((o) => ({ ...o, ...p })), a = useAction(addGame, { onDone: async (id) => { if (link) await linkMetadata({ gameId: id, igdbId: link }); router.push(`/games/${id}`); } });
  return <form className="max-w-3xl space-y-6" onSubmit={(e) => { e.preventDefault(); a.run({ ...v, genres: looked.filter((g) => v.genres.includes(g)), ownGenres: v.genres.filter((g) => !looked.includes(g)), platform, status }); }}>
    <Field label="Title"><input className="field text-lg" required autoFocus value={v.title} onChange={(e) => { set({ title: e.target.value }); setLink(null); }} /></Field>
    {igdb && <Lookup title={v.title} pick={(m) => { setLink(m.igdbId ?? null); setLooked(m.genres ?? []); setV({ ...blank, ...Object.fromEntries(Object.entries(m).filter(([k, x]) => k in blank && x !== undefined)) } as Meta); }} />}
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Platform"><input className="field" required list="platforms" value={platform} onChange={(e) => setPlatform(e.target.value)} placeholder="PlayStation 2" /><datalist id="platforms">{platforms.map((p) => <option key={p} value={p} />)}</datalist></Field><Field label="Where are you with it?" hint="Unknown keeps it out of the monthly draw until you confirm."><select className="field" value={status} onChange={(e) => setStatus(e.target.value)}>{STATUS_KEYS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></Field></div>
    <details className="border-t pt-5"><summary className="font-semibold">More details</summary><div className="mt-5 space-y-6"><Fields v={v} set={set} suggest={suggest} /></div></details>
    {a.error && <Note tone="error">{a.error.text}</Note>}<Button type="submit" tone="primary" disabled={a.pending}>{a.pending ? "Adding" : "Add to library"}</Button></form>;
}
function Lookup({ title, pick, input }: { title: string; pick?: (m: GameMetadata) => void; input?: string }) {
  const [q, setQ] = useState(title), [hits, setHits] = useState<GameMetadata[] | null>(null), a = useAction(lookUpMetadata, { onDone: setHits }), text = input === undefined ? title : q;
  return <div>{input !== undefined && <Field label="Search IGDB"><input className="field" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); a.run(q); } }} /></Field>}<Button small className="mt-2" disabled={!text.trim() || a.pending} onClick={() => a.run(text)}>{a.pending ? "Searching" : "Look it up on IGDB"}</Button>{a.error && <Note tone="error" className="mt-3">{a.error.text}</Note>}
    {hits && (hits.length ? <ul className="mt-3 divide-y border-y">{hits.map((h) => <li key={h.igdbId} className="flex items-center justify-between gap-4 py-2"><span><span className="font-semibold">{h.title}</span> <span className="hint">{[h.releaseYear, h.platforms?.slice(0, 4).join(", ")].filter(Boolean).join(" · ")}</span></span>{pick ? <Button small onClick={() => { pick(h); setHits(null); }}>Use this</Button> : <ActionButton action={linkMetadata} input={{ gameId: input!, igdbId: h.igdbId! }} small onDone={() => setHits(null)}>Use this</ActionButton>}</li>)}</ul> : <p className="hint mt-3">IGDB has nothing under that name.</p>)}</div>;
}

const LABELS: Record<string, string> = { title: "Title", kind: "Kind", description: "Description", releaseDate: "Release date", developers: "Developers", publishers: "Publishers", genres: "Genres", themes: "Setting and mood", franchises: "Series", countries: "Country", singlePlayer: "Single-player", multiplayer: "Multiplayer", ttbMain: "Main story length", ttbExtra: "Length with extras", ttbComplete: "Length of everything", coverUrl: "Cover", bannerUrl: "Banner", modes: "Modes", platforms: "Platforms" };
/** Saves only the fields that were changed, because saving a field is what locks it. */
export function EditGame({ gameId, initial, locked, suggest, igdb }: { gameId: string; initial: Meta; locked: string[]; suggest: Suggest; igdb: boolean }) {
  const [v, setV] = useState(initial), a = useAction(editMetadata, { success: "Saved." }), set = (p: Partial<Meta>) => { a.clear(); setV((o) => ({ ...o, ...p })); };
  const changes = Object.fromEntries((Object.keys(v) as (keyof Meta)[]).filter((k) => JSON.stringify(v[k]) !== JSON.stringify(initial[k])).map((k) => [k, v[k]]));
  return <div className="grid gap-x-16 gap-y-12 xl:grid-cols-[3fr_2fr]">
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); a.run({ gameId, changes }); }}><Field label="Title"><input className="field text-lg" required value={v.title} onChange={(e) => set({ title: e.target.value })} /></Field><Fields v={v} set={set} suggest={suggest} />
      {a.error && <Note tone="error">{a.error.text}</Note>}<div className="flex items-center gap-3"><Button type="submit" tone="primary" disabled={a.pending || !Object.keys(changes).length}>Save changes</Button>{a.done && <Note tone="good">{a.done}</Note>}</div></form>
    <div><Section title="Artwork"><Artwork gameId={gameId} /></Section>
      <Section title="Locked fields">{locked.length ? <><p className="hint mb-3">You changed these, so a sync will not touch them.</p><ul className="divide-y border-y">{locked.map((f) => <li key={f} className="flex items-center justify-between py-1.5"><span className="flex items-center gap-2"><Lock size={15} aria-hidden className="text-muted" />{LABELS[f] ?? f}</span><ActionButton action={unlockMetadata} input={{ gameId, fields: [f] }} small tone="quiet">Unlock</ActionButton></li>)}</ul></> : <p className="text-muted">None. Any field you change is locked, so a sync cannot undo your correction.</p>}</Section>
      {igdb && <Section title="Match with IGDB"><p className="hint mb-3">If the details belong to another game, choose the right one.</p><Lookup title={initial.title} input={gameId} /></Section>}</div></div>;
}
function Artwork({ gameId }: { gameId: string }) {
  const [state, setState] = useState<Record<string, string>>({}), router = useRouter(), url = useAction(artFromUrl, { success: "Saved." }), file = useRef<HTMLInputElement>(null), [kind, setKind] = useState<"cover" | "banner">("cover");
  const send = async (f: File) => { setState({ busy: "1" }); const r = await fetch(`/api/upload-art?game=${gameId}&kind=${kind}`, { method: "POST", body: f, headers: { "content-type": "application/octet-stream" } }).catch(() => null), d = await r?.json().catch(() => null); setState(r?.ok ? { done: "Saved." } : { error: d?.error ?? "The picture could not be sent." }); router.refresh(); };
  return <div className="space-y-4"><Field label="Which picture"><select className="field" value={kind} onChange={(e) => setKind(e.target.value as "cover")}><option value="cover">Cover (tall)</option><option value="banner">Banner (wide)</option></select></Field>
    <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ""; }} /><Button small onClick={() => file.current?.click()} disabled={!!state.busy}>{state.busy ? "Sending" : "Choose a file"}</Button>
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); url.run({ gameId, kind, url: String(new FormData(e.currentTarget).get("url")) }); }}><Field label="Or a web address" className="flex-1"><input name="url" type="url" className="field" required placeholder="https://" /></Field><Button type="submit" disabled={url.pending}>Use</Button></form>
    {(state.error || url.error) && <Note tone="error">{state.error ?? url.error?.text}</Note>}{(state.done || url.done) && <Note tone="good">Saved.</Note>}</div>;
}
