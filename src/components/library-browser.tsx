"use client";
import Link from "next/link";
import { useState } from "react";
import { addGenresTo, collect, exclude, setHistory, setStatus, tagGames } from "@/app/actions/library";
import { formatHours, plural } from "@/lib/format";
import { STATUS_KEYS, STATUS_LABEL } from "@/lib/labels";
import type { GameCardData } from "@/modules/library/service";
import { DialogButton } from "./dialog";
import { Cover, GameCard } from "./game";
import { TagInput } from "./pickers";
import { Button, Note, cx } from "./ui";
import { useAction } from "./use-action";

const GRID = { s: "grid-cols-4 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]", m: "grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]", l: "grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]" };
const SIZES = { s: "(max-width: 40rem) 24vw, 7.5rem", m: "(max-width: 40rem) 31vw, 10rem", l: "(max-width: 40rem) 46vw, 14rem" };

export function LibraryBrowser({ items, view, size, collections, genres }: { items: GameCardData[]; view: "grid" | "list"; size: "s" | "m" | "l"; collections: { id: string; name: string }[]; genres: string[] }) {
  const [selecting, setSelecting] = useState(false), [picked, setPicked] = useState<Set<string>>(new Set());
  const flip = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const box = (g: GameCardData, cls: string) => <label className={cx("grid size-11 place-items-center", cls)}><input type="checkbox" className="check" checked={picked.has(g.id)} onChange={() => flip(g.id)} aria-label={`Select ${g.title}`} /></label>;
  return <>
    <div className="mb-3 flex justify-end"><Button small tone="quiet" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setPicked(new Set()); }}>{selecting ? "Stop selecting" : "Select several"}</Button></div>
    {view === "grid" ? <ul className={cx("grid", GRID[size])}>{items.map((g) => <li key={g.id} className={cx("relative", picked.has(g.id) && "rounded-md outline-2 outline-offset-4 outline-accent")}><GameCard game={g} sizes={SIZES[size]} />{selecting && box(g, "absolute top-1 left-1 rounded-md bg-ground/85")}</li>)}</ul>
      : <ul className="divide-y border-y">{items.map((g) => <li key={g.id} className="flex items-center gap-3 py-2">{selecting && box(g, "")}<Link href={`/games/${g.id}`} className="grid min-w-0 flex-1 grid-cols-[2.25rem_1fr_auto] items-center gap-x-4 rounded-md hover:text-accent lg:grid-cols-[2.25rem_3fr_2fr_6rem_6rem_4rem]"><Cover game={g} sizes="36px" className={cx("!rounded-sm", !g.owned && "opacity-60 grayscale")} /><span className="min-w-0"><span className="block truncate font-semibold">{g.title}</span><span className="hint block truncate">{[g.releaseYear, g.genres.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</span></span><span className="hint hidden truncate lg:block">{g.platforms.join(", ")}</span><span className="hint hidden lg:block">{STATUS_LABEL[g.status]}</span><span className="hint text-right tabular-nums">{g.minutes ? formatHours(g.minutes) : ""}</span><span className="hidden text-right font-semibold tabular-nums lg:block">{g.rating ?? ""}</span></Link></li>)}</ul>}
    {selecting && <BulkBar ids={[...picked]} all={() => setPicked(new Set(items.map((i) => i.id)))} collections={collections} genres={genres} done={() => setPicked(new Set())} />}
  </>;
}
function BulkBar({ ids, all, collections, genres, done }: { ids: string[]; all: () => void; collections: { id: string; name: string }[]; genres: string[]; done: () => void }) {
  const opt = { onDone: done, success: "Done." }, status = useAction(setStatus, opt), history = useAction(setHistory, opt), ex = useAction(exclude, opt), tag = useAction(tagGames, opt), genre = useAction(addGenresTo, opt), col = useAction(collect, opt), [tags, setTags] = useState<string[]>([]), [more, setMore] = useState<string[]>([]);
  const list = [status, history, ex, tag, genre, col], error = list.find((a) => a.error)?.error, busy = list.some((a) => a.pending), off = !ids.length || busy;
  return <div role="region" aria-label="Change selected games" className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 border-t border-edge bg-raised px-4 py-3 sm:px-8 lg:bottom-0"><div className="mx-auto flex max-w-[88rem] flex-wrap items-center gap-2">
    <p className="mr-2 font-semibold tabular-nums" aria-live="polite">{plural(ids.length, "game")} selected</p><Button small tone="quiet" onClick={all}>All on this page</Button>
    <select aria-label="Set status" className="field !w-auto" value="" disabled={off} onChange={(e) => status.run({ ids, status: e.target.value })}><option value="">Set status</option>{STATUS_KEYS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
    <select aria-label="Set play history" className="field !w-auto" value="" disabled={off} onChange={(e) => history.run({ ids, history: e.target.value })}><option value="">Play history</option><option value="unplayed">Never played</option><option value="played">Played before</option><option value="unknown">Not known</option></select>
    <select aria-label="Monthly draw" className="field !w-auto" value="" disabled={off} onChange={(e) => ex.run({ ids, excluded: e.target.value === "no" })}><option value="">Monthly draw</option><option value="yes">Allow</option><option value="no">Exclude</option></select>
    {collections.length > 0 && <select aria-label="Add to a collection" className="field !w-auto" value="" disabled={off} onChange={(e) => col.run({ collectionId: e.target.value, ids, member: true })}><option value="">Add to collection</option>{collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
    <DialogButton label="Add genres" small disabled={off} title={`Add genres to ${plural(ids.length, "game")}`}>{(close) => <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); genre.run({ ids, genres: more }); setMore([]); close(); }}><TagInput label="Genres" value={more} onChange={setMore} suggestions={genres} hint="Choose one you have, or type a new one. The genres these games already have stay." /><Button type="submit" tone="primary" disabled={!more.length}>Add genres</Button></form>}</DialogButton>
    <DialogButton label="Add tags" small disabled={off} title={`Tag ${plural(ids.length, "game")}`}>{(close) => <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); tag.run({ ids, tags }); setTags([]); close(); }}><TagInput label="Tags" value={tags} onChange={setTags} /><Button type="submit" tone="primary" disabled={!tags.length}>Add tags</Button></form>}</DialogButton>
    {error && <Note tone="error">{error.text}</Note>}</div></div>;
}
