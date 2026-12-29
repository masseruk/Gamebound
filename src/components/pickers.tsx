"use client";
import { ChevronDown, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { artUrl } from "./game";
import { cx } from "./ui";

export type PickedGame = { id: string; title: string; releaseYear?: number | null; coverUrl?: string | null };

/** A combobox over the library. With nothing typed it offers the games being played. */
export function GamePicker({ value, onChange, label = "Game", hint, clearable = true, autoFocus }: { value: PickedGame | null; onChange: (g: PickedGame | null) => void; label?: string; hint?: string; clearable?: boolean; autoFocus?: boolean }) {
  const id = useId(), [q, setQ] = useState(""), [open, setOpen] = useState(false), [items, setItems] = useState<PickedGame[]>([]), [at, setAt] = useState(0), [state, setState] = useState<"" | "loading" | "failed">("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const c = new AbortController(), t = setTimeout(async () => {
      setState("loading");
      try { const r = await fetch(`/api/games?q=${encodeURIComponent(q)}`, { signal: c.signal }); if (!r.ok) throw new Error(); setItems(await r.json()); setAt(0); setState(""); } catch { if (!c.signal.aborted) setState("failed"); }
    }, q ? 160 : 0);
    return () => { clearTimeout(t); c.abort(); };
  }, [q, open]);
  const pick = (g: PickedGame) => { onChange(g); setOpen(false); setQ(""); };
  if (value) return (
    <div><span className="mb-1.5 block text-sm font-semibold">{label}</span>
      <div className="field flex items-center justify-between gap-2 py-1 pr-1"><span className="truncate">{value.title}{value.releaseYear ? <span className="text-muted"> ({value.releaseYear})</span> : null}</span>
        <button type="button" onClick={() => { onChange(null); setOpen(true); setTimeout(() => input.current?.focus(), 0); }} className="btn btn-quiet btn-sm">{clearable ? "Change" : "Replace"}</button></div></div>
  );
  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      <input ref={input} id={id} autoFocus={autoFocus} className="field" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && items[at] ? `${id}-${at}` : undefined} autoComplete="off" placeholder="Search your library" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setAt((i) => Math.min(items.length - 1, i + 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); } if (e.key === "Enter" && open && items[at]) { e.preventDefault(); pick(items[at]); } if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); } }} />
      {hint && <span className="hint mt-1.5 block">{hint}</span>}
      {open && <ul id={`${id}-list`} role="listbox" aria-label={label} className="absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-edge bg-raised p-1">
        {items.map((g, i) => <li key={g.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); pick(g); }} onMouseEnter={() => setAt(i)} className={cx("flex cursor-pointer items-center gap-3 rounded-sm px-2 py-2", i === at && "bg-line")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {g.coverUrl ? <img src={artUrl(g.id, "cover", 160, g.coverUrl)} alt="" className="h-10 w-7 rounded-sm bg-line object-cover" /> : <span className="h-10 w-7 rounded-sm bg-line" />}<span className="min-w-0 truncate">{g.title}{g.releaseYear ? <span className="text-muted"> ({g.releaseYear})</span> : null}</span></li>)}
        {!items.length && <li role="option" aria-selected={false} aria-disabled className="px-3 py-3 text-muted">{state === "failed" ? "Search is not available right now." : state === "loading" ? "Searching" : q ? "Nothing in your library matches." : "Type to search."}</li>}
      </ul>}
    </div>
  );
}

export type Option = { value: string; label?: string; n?: number };
/** Several choices from a list, folded away until wanted. */
export function MultiPick({ label, options, value, onChange, name, empty = "Any" }: { label: string; options: Option[]; value: string[]; onChange?: (v: string[]) => void; name?: string; empty?: string }) {
  const [q, setQ] = useState("");
  const missing = value.filter((v) => !options.some((o) => o.value === v)).map((v): Option => ({ value: v }));
  const all = [...missing, ...options], nameOf = (v: string) => all.find((o) => o.value === v)?.label ?? v;
  const shown = all.filter((o) => (o.label ?? o.value).toLowerCase().includes(q.toLowerCase())).slice(0, 80);
  const toggle = (v: string) => onChange?.(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <details className="group rounded-md border border-line open:border-edge">
      <summary className="flex min-h-11 list-none items-center gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden"><span className="font-semibold">{label}</span><span className={cx("min-w-0 flex-1 truncate text-right text-sm", value.length ? "text-accent" : "text-muted")}>{value.length ? value.map(nameOf).join(", ") : empty}</span><ChevronDown size={18} aria-hidden className="shrink-0 text-muted transition-transform group-open:rotate-180" /></summary>
      <div className="border-t px-3 pt-2 pb-3">
        {all.length > 12 && <input className="field mb-2" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find in ${label.toLowerCase()}`} aria-label={`Find in ${label.toLowerCase()}`} />}
        <div className="max-h-60 overflow-y-auto">{shown.map((o) => <label key={o.value} className="flex min-h-10 items-center gap-3 rounded-sm px-1 hover:bg-raised"><input type="checkbox" className="check" name={name} value={o.value} checked={value.includes(o.value)} onChange={() => toggle(o.value)} /><span className="flex-1">{o.label ?? o.value}</span>{o.n !== undefined && <span className="hint tabular-nums">{o.n.toLocaleString("en-GB")}</span>}</label>)}
          {!shown.length && <p className="hint py-2">{all.length ? "Nothing matches." : "Your library has none of these yet."}</p>}</div>
        {value.length > 0 && <button type="button" onClick={() => onChange?.([])} className="btn btn-quiet btn-sm mt-1">Clear</button>}
      </div>
    </details>
  );
}

/** Words typed one at a time, for tags, genres and studios. */
export function TagInput({ label, value, onChange, hint, suggestions = [] }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string; suggestions?: string[] }) {
  const id = useId(), [text, setText] = useState("");
  const add = (raw: string) => { const next = raw.split(",").map((s) => s.trim()).filter((s) => s && !value.some((v) => v.toLowerCase() === s.toLowerCase())); if (next.length) onChange([...value, ...next]); setText(""); };
  return (
    <div><label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      <div className="field flex flex-wrap items-center gap-1.5 py-1.5">
        {value.map((v) => <span key={v} className="inline-flex items-center rounded-sm bg-raised pl-2.5 text-sm">{v}<button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="grid size-8 place-items-center text-muted hover:text-text"><X size={14} aria-hidden /></button></span>)}
        <input id={id} list={`${id}-s`} className="min-h-8 min-w-28 flex-1 bg-transparent outline-none" value={text} onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setText(e.target.value))} onBlur={() => add(text)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } if (e.key === "Backspace" && !text) onChange(value.slice(0, -1)); }} placeholder={value.length ? "" : "Type and press Enter"} />
        <datalist id={`${id}-s`}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist></div>
      {hint && <span className="hint mt-1.5 block">{hint}</span>}</div>
  );
}

/** Hours and minutes, held as minutes. Empty means not known. */
export function DurationField({ label, value, onChange, hint }: { label: string; value: number | null; onChange: (v: number | null) => void; hint?: string }) {
  const id = useId(), h = value === null ? "" : String(Math.floor(value / 60)), m = value === null ? "" : String(value % 60);
  const set = (hs: string, ms: string) => onChange(hs === "" && ms === "" ? null : Math.max(0, Math.floor(Number(hs) || 0)) * 60 + Math.max(0, Math.floor(Number(ms) || 0)));
  return <fieldset><legend className="mb-1.5 text-sm font-semibold">{label}</legend><div className="flex items-center gap-2">
    <input id={`${id}h`} type="number" min={0} inputMode="numeric" className="field w-24" value={h} onChange={(e) => set(e.target.value, m)} aria-label={`${label}, hours`} /><span className="hint">h</span><input type="number" min={0} max={59} inputMode="numeric" className="field w-20" value={m} onChange={(e) => set(h, e.target.value)} aria-label={`${label}, minutes`} /><span className="hint">min</span></div>{hint && <p className="hint mt-1.5">{hint}</p>}</fieldset>;
}
