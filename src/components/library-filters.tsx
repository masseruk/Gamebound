"use client";
import { LayoutGrid, List, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { removePreset, saveLibraryPreset } from "@/app/actions/library";
import { STATUS_KEYS, STATUS_LABEL, STOREFRONT_LABEL } from "@/lib/labels";
import { plural } from "@/lib/format";
import type { LibraryFilters } from "@/modules/library/filters";
import type { Facets } from "@/modules/library/service";
import { ActionButton, Dialog, DialogButton } from "./dialog";
import { MultiPick } from "./pickers";
import { Button, Field, Note, cx } from "./ui";
import { useAction } from "./use-action";

const SORT_LABELS = { title: "Title", added: "Recently added", released: "Release date", playtime: "Most played", length: "Shortest first", rating: "Highest rated", lastPlayed: "Last played" };
const BASE: Record<string, unknown> = { owned: "owned", kind: "game", sort: "title", page: 1 };
const query = (f: LibraryFilters) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) { if (v === undefined || v === null || v === "" || BASE[k] === v) continue; if (Array.isArray(v)) v.forEach((x) => p.append(k, String(x))); else p.set(k, String(v)); }
  const s = p.toString();
  return s ? `?${s}` : "";
};
const NAMES: Partial<Record<keyof LibraryFilters, string>> = { decade: "Decade", yearFrom: "From", yearTo: "Until", lengthMin: "Length from", lengthMax: "Length to", hoursMin: "Played from", hoursMax: "Played to", ratingMin: "Rated at least" };

export function LibraryFilterBar({ filters: f, facets, presets, view, size, total }: { filters: LibraryFilters; facets: Facets; presets: { id: string; name: string; query: string }[]; view: "grid" | "list"; size: "s" | "m" | "l"; total: number }) {
  const router = useRouter(), [open, setOpen] = useState(false), [q, setQ] = useState(f.q), [draft, setDraft] = useState(f), [name, setName] = useState(""), [pending, start] = useTransition(), typed = useRef(false), save = useAction(saveLibraryPreset, { success: "Preset saved." });
  const go = (patch: Partial<LibraryFilters>) => start(() => router.push(`/library${query({ ...f, q, page: 1, ...patch })}`, { scroll: false }));
  useEffect(() => { if (!typed.current) return; const t = setTimeout(() => { typed.current = false; go({ q }); }, 300); return () => clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of text should search */ }, [q]);
  const named = (l: { id: string; name: string }[]) => l.map((c) => ({ value: c.id, label: c.name }));
  const chips: { label: string; patch: Partial<LibraryFilters> }[] = [];
  const lists: [keyof LibraryFilters, (v: string) => string][] = [["platform", (v) => v], ["store", (v) => STOREFRONT_LABEL[v]], ["genre", (v) => v], ["developer", (v) => v], ["publisher", (v) => v], ["status", (v) => STATUS_LABEL[v]], ["tag", (v) => facets.tags.find((t) => t.id === v)?.name ?? "Tag"], ["collection", (v) => facets.collections.find((t) => t.id === v)?.name ?? "Collection"]];
  for (const [k, l] of lists) for (const v of f[k] as string[]) chips.push({ label: l(v), patch: { [k]: (f[k] as string[]).filter((x) => x !== v) } });
  for (const [k, l] of Object.entries(NAMES)) if (f[k as "decade"] !== undefined) chips.push({ label: k === "decade" ? `${f.decade}s` : `${l} ${f[k as "decade"]}${/length|hours/.test(k) ? " h" : ""}`, patch: { [k]: undefined } });
  if (f.played) chips.push({ label: { played: "Played", unplayed: "Never played", unknown: "History not known" }[f.played], patch: { played: undefined } });
  if (f.eligible) chips.push({ label: f.eligible === "yes" ? "Can be drawn" : "Cannot be drawn", patch: { eligible: undefined } });
  if (f.gotm) chips.push({ label: f.gotm === "yes" ? "Was a Game of the Month" : "Never a Game of the Month", patch: { gotm: undefined } });
  if (f.single) chips.push({ label: "Single-player", patch: { single: undefined } });
  if (f.owned !== "owned") chips.push({ label: f.owned === "removed" ? "No longer owned" : "Owned or not", patch: { owned: "owned" } });
  if (f.kind !== "game") chips.push({ label: f.kind === "extras" ? "DLC and extras" : "Games and extras", patch: { kind: "game" } });
  const set = (p: Partial<LibraryFilters>) => setDraft((d) => ({ ...d, ...p }));
  const num = (k: "yearFrom" | "yearTo" | "lengthMin" | "lengthMax" | "hoursMin" | "hoursMax" | "ratingMin", label: string, step = 1) => <Field label={label}><input type="number" min={0} step={step} className="field" value={draft[k] ?? ""} onChange={(e) => set({ [k]: e.target.value === "" ? undefined : Number(e.target.value) })} /></Field>;
  const pick = (k: "played" | "eligible" | "gotm" | "single" | "owned" | "kind", label: string, options: [string, string][]) => <Field label={label}><select className="field" value={draft[k] ?? ""} onChange={(e) => set({ [k]: e.target.value || undefined })}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>;
  return <div className="mb-6">
    <div className="flex flex-wrap items-center gap-2">
      <form className="min-w-52 flex-1" role="search" onSubmit={(e) => { e.preventDefault(); typed.current = false; go({ q }); }}><input type="search" className="field" placeholder="Search titles" aria-label="Search titles" value={q} onChange={(e) => { typed.current = true; setQ(e.target.value); }} /></form>
      <Button onClick={() => { setDraft(f); setOpen(true); }}><SlidersHorizontal size={18} aria-hidden />Filters{chips.length > 0 && <span className="tabular-nums text-accent">{chips.length}</span>}</Button>
      <select aria-label="Sort by" className="field !w-auto" value={f.sort} onChange={(e) => go({ sort: e.target.value as LibraryFilters["sort"] })}>{Object.entries(SORT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <span className="flex rounded-md bg-raised">{([["grid", LayoutGrid, "Covers"], ["list", List, "List"]] as const).map(([v, I, l]) => <button key={v} type="button" aria-label={l} title={l} aria-pressed={view === v} onClick={() => go({ view: v })} className={cx("grid size-11 place-items-center rounded-md", view === v ? "bg-line text-accent" : "text-muted")}><I size={18} aria-hidden /></button>)}</span>
      {view === "grid" && <select aria-label="Cover size" className="field !hidden !w-auto sm:!block" value={size} onChange={(e) => go({ size: e.target.value as "s" })}><option value="s">Small covers</option><option value="m">Medium covers</option><option value="l">Large covers</option></select>}
    </div>
    <div className="mt-4 flex min-h-9 flex-wrap items-center gap-2"><p aria-live="polite" className={cx("mr-2 text-muted tabular-nums", pending && "opacity-50")}>{plural(total, "game")}</p>
      {chips.map((c, i) => <button key={i} type="button" onClick={() => go(c.patch)} className="btn btn-sm btn-plain" aria-label={`Remove filter: ${c.label}`}>{c.label}<span aria-hidden className="text-muted">×</span></button>)}
      {chips.length > 0 && <><Link href="/library" className="btn btn-sm btn-quiet">Clear all</Link><DialogButton label="Save as a preset" small tone="quiet" title="Save these filters">{(close) => <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.run({ name, filters: f }); close(); }}><Field label="Name"><input className="field" required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field><Button type="submit" tone="primary">Save</Button></form>}</DialogButton></>}
      {!chips.length && presets.map((p) => <span key={p.id} className="inline-flex items-center rounded-md border border-line"><Link href={`/library${p.query}`} className="btn btn-sm">{p.name}</Link><ActionButton action={removePreset} input={p.id} small tone="quiet" aria-label={`Delete the preset ${p.name}`}>×</ActionButton></span>)}
      {save.error && <Note tone="error">{save.error.text}</Note>}</div>
    <Dialog open={open} onClose={() => setOpen(false)} title="Filters" wide><form className="space-y-6" onSubmit={(e) => { e.preventDefault(); setOpen(false); start(() => router.push(`/library${query({ ...draft, q, page: 1 })}`)); }}>
      <div className="grid gap-3 md:grid-cols-2"><MultiPick label="Platform" options={facets.platforms} value={draft.platform} onChange={(platform) => set({ platform })} /><MultiPick label="Storefront" options={facets.stores.map((s) => ({ ...s, label: STOREFRONT_LABEL[s.value] }))} value={draft.store} onChange={(v) => set({ store: v as LibraryFilters["store"] })} />
        <MultiPick label="Status" options={STATUS_KEYS.map((value) => ({ value, label: STATUS_LABEL[value] }))} value={draft.status} onChange={(v) => set({ status: v as LibraryFilters["status"] })} /><MultiPick label="Genre" options={facets.genres} value={draft.genre} onChange={(genre) => set({ genre })} /><MultiPick label="Developer" options={facets.developers} value={draft.developer} onChange={(developer) => set({ developer })} /><MultiPick label="Publisher" options={facets.publishers} value={draft.publisher} onChange={(publisher) => set({ publisher })} />
        <MultiPick label="Collection" options={named(facets.collections)} value={draft.collection} onChange={(collection) => set({ collection })} /><MultiPick label="Tag" options={named(facets.tags)} value={draft.tag} onChange={(tag) => set({ tag })} /></div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4"><Field label="Decade"><select className="field" value={draft.decade ?? ""} onChange={(e) => set({ decade: e.target.value ? +e.target.value : undefined })}><option value="">Any</option>{facets.decades.map((d) => <option key={d.value} value={d.value}>{d.value}s</option>)}</select></Field>{num("yearFrom", "Released from")}{num("yearTo", "Released until")}{num("ratingMin", "Rated at least", 0.5)}
        {num("lengthMin", "Length from (h)")}{num("lengthMax", "Length to (h)")}{num("hoursMin", "Played from (h)")}{num("hoursMax", "Played to (h)")}</div>
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">{pick("played", "Play history", [["", "Any"], ["unplayed", "Never played"], ["played", "Played"], ["unknown", "Not known"]])}{pick("eligible", "Monthly draw", [["", "Any"], ["yes", "Can be drawn"], ["no", "Cannot be drawn"]])}{pick("gotm", "Game of the Month", [["", "Any"], ["yes", "Has been one"], ["no", "Never been one"]])}
        {pick("single", "Single-player", [["", "Any"], ["yes", "Has single-player"]])}{pick("owned", "Ownership", [["owned", "Owned"], ["removed", "No longer owned"], ["any", "Either"]])}{pick("kind", "Kind", [["game", "Games"], ["extras", "DLC, demos and software"], ["any", "Everything"]])}</div>
      <div className="flex gap-2"><Button type="submit" tone="primary">Show games</Button><Button tone="quiet" onClick={() => setOpen(false)}>Cancel</Button></div></form></Dialog>
  </div>;
}
