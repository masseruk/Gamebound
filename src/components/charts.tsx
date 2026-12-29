"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { formatHours } from "@/lib/format";
import { cx } from "./ui";

export type Datum = { label: string; value: number; href?: string; full?: string };
type Unit = "count" | "minutes" | "rating";
const show = (v: number, u: Unit) => (u === "minutes" ? formatHours(v) : v.toLocaleString("en-GB"));

/** Ranked amounts: every bar is labelled, so there is nothing to look up. */
export function BarList({ data, unit = "count", title }: { data: Datum[]; unit?: Unit; title: string }) {
  const [all, setAll] = useState(false), max = Math.max(1, ...data.map((d) => d.value)), rows = all ? data : data.slice(0, 8);
  if (!data.length) return <p className="text-muted">Nothing recorded in this period.</p>;
  return <><ul aria-label={title} className="space-y-1">{rows.map((d) => {
    const row = <><span className="flex justify-between gap-4 text-sm"><span className="truncate group-hover:text-accent">{d.label}</span><span className="font-semibold">{show(d.value, unit)}</span></span><span aria-hidden className="mt-1 block h-2"><span className="block h-full rounded-r-[4px] bg-accent transition-[filter] group-hover:brightness-125" style={{ width: `max(2px, ${(d.value / max) * 100}%)` }} /></span></>;
    return <li key={d.label + (d.href ?? "")}>{d.href ? <Link href={d.href} className="group block rounded-sm py-1.5">{row}</Link> : <span className="group block py-1.5">{row}</span>}</li>;
  })}</ul>{data.length > 8 && <button type="button" className="btn btn-quiet btn-sm mt-1 -ml-3" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${data.length}`}</button>}</>;
}

const nice = (max: number, unit: Unit) => {
  const scale = unit === "minutes" ? 60 : 1, m = Math.max(1, max / scale), p = 10 ** Math.floor(Math.log10(m)), step = [1, 2, 5, 10].map((s) => s * p).find((s) => m <= s * 4) ?? p * 10, s = Math.max(1, step / (m <= step * 2 ? 2 : 1));
  const top = Math.ceil(m / s) * s;
  return Array.from({ length: Math.round(top / s) + 1 }, (_, i) => i * s * scale);
};
/** Amounts over time or along a scale. Point at, or move focus to, a column for its value. */
export function Columns({ data, unit = "count", title, note }: { data: Datum[]; unit?: Unit; title: string; note?: string }) {
  const [at, setAt] = useState<number | null>(null), id = useId(), peak = Math.max(0, ...data.map((d) => d.value));
  if (!data.length || !peak) return <p className="text-muted">Nothing recorded in this period.</p>;
  const ticks = nice(peak, unit), top = ticks.at(-1)!, every = Math.ceil(data.length / 12), cur = at === null ? null : data[at];
  return <figure aria-labelledby={id}><figcaption id={id} className="sr-only">{title}</figcaption>
    <div className="-mt-10 overflow-x-auto overflow-y-hidden pt-10"><div style={{ minWidth: data.length * 25 + 40 }}><div className="relative ml-10 h-52" onPointerLeave={() => setAt(null)}>
      {ticks.map((t) => <span key={t} aria-hidden className="absolute inset-x-0 border-t" style={{ bottom: `${(t / top) * 100}%`, borderColor: t ? "color-mix(in srgb, var(--color-line) 60%, transparent)" : "var(--color-edge)" }}><span className="absolute -left-10 w-8 -translate-y-1/2 text-right text-xs text-muted">{unit === "minutes" ? `${t / 60} h` : t}</span></span>)}
      <ul className="absolute inset-0 flex items-stretch">{data.map((d, i) => { const Box = d.href ? Link : "span"; return <li key={d.label + i} className="flex-1"><Box href={d.href as string} tabIndex={0} aria-label={`${d.full ?? d.label}: ${show(d.value, unit)}`} {...(d.href ? {} : { role: "img" })} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} className="flex h-full items-end justify-center px-px"><span className={cx("block w-full max-w-6 rounded-t-[4px] bg-accent transition-[filter]", at === i && "brightness-125")} style={{ height: d.value ? `max(2px, ${(d.value / top) * 100}%)` : 0 }} /></Box></li>; })}</ul>
      {cur && <span aria-hidden className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-sm border border-edge bg-raised px-2.5 py-1.5 text-sm whitespace-nowrap" style={{ left: `clamp(3.5rem, ${((at! + 0.5) / data.length) * 100}%, calc(100% - 3.5rem))`, bottom: "auto", top: `calc(${100 - (cur.value / top) * 100}% - 6px)` }}><strong className="tabular-nums">{show(cur.value, unit)}</strong> <span className="text-muted">{cur.full ?? cur.label}</span></span>}</div>
    <div aria-hidden className="mt-2 ml-10 flex text-xs text-muted">{data.map((d, i) => <span key={i} className={cx("flex min-w-0 flex-1 whitespace-nowrap", i === 0 ? "justify-start" : i === data.length - 1 ? "justify-end" : "justify-center", i % (every * 2) !== 0 && "max-sm:invisible")}>{i % every === 0 ? d.label : ""}</span>)}</div></div></div>
    {note && <p className="hint mt-3">{note}</p>}
    <details className="mt-2"><summary className="hint">Show as a table</summary><table className="mt-2 text-sm"><tbody>{data.map((d, i) => <tr key={i}><th className="py-1 pr-6 text-left font-normal text-muted">{d.full ?? d.label}</th><td className="text-right">{show(d.value, unit)}</td></tr>)}</tbody></table></details></figure>;
}
