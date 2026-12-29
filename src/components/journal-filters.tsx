"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
/** A plain form, so it works before scripts load and can be bookmarked. */
export function JournalFilters({ q, tag, scope, pictures, order, tags, keep, filtered }: { q: string; tag: string; scope: string; pictures: boolean; order: string; tags: { id: string; name: string }[]; keep: Record<string, string | undefined>; filtered: boolean }) {
  const router = useRouter(), form = useRef<HTMLFormElement>(null);
  const go = () => { const p = new URLSearchParams([...new FormData(form.current!)].filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1])); router.push(`/journal${p.size ? `?${p}` : ""}`, { scroll: false }); };
  return <form ref={form} role="search" action="/journal" className="mb-8 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(); }}>
    {Object.entries(keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
    <input type="search" name="q" key={q} defaultValue={q} className="field min-w-52 flex-1" placeholder="Search what you wrote" aria-label="Search the journal" />
    {tags.length > 0 && <select name="tag" aria-label="Tag" className="field !w-auto" key={`t${tag}`} defaultValue={tag} onChange={go}><option value="">Any tag</option>{tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
    <select name="scope" aria-label="Which games" key={`s${scope}`} className="field !w-auto" defaultValue={scope} onChange={go}><option value="">All games</option><option value="monthly">Games of the Month</option><option value="ordinary">Other games</option></select>
    <select name="order" aria-label="Order" key={`o${order}`} className="field !w-auto" defaultValue={order} onChange={go}><option value="">Newest first</option><option value="oldest">Oldest first</option></select>
    <label className="flex min-h-11 items-center gap-2 px-1"><input type="checkbox" name="pictures" value="1" key={`p${pictures}`} className="check" defaultChecked={pictures} onChange={go} />With pictures</label>
    {filtered && <Link href="/journal" className="btn btn-sm btn-quiet">Clear</Link>}</form>;
}
