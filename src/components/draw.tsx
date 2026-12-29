"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { removePreset } from "@/app/actions/library";
import { chooseGame, drawShortlist, rerollShortlist, saveSelectionPreset, toggleTheme } from "@/app/actions/month";
import type { SelectionFilters, ShortCandidate } from "@/modules/challenge/types";
import type { Facets } from "@/modules/library/service";
import { formatHours, plural } from "@/lib/format";
import { ActionButton, Confirm, Dialog, DialogButton } from "./dialog";
import { Cover } from "./game";
import { SelectionFilterFields } from "./selection-filters";
import { Button, Field, LinkButton, Note, cx } from "./ui";
import { useAction } from "./use-action";

type Pool = { count: number; suggestions: { key: string; label: string; count: number }[] };
export type Preset = { id: string; name: string; filters: SelectionFilters };
type Theme = { name: string; description: string | null } | null;

export function DrawPanel({ initial, empty, facets, theme, themeOff, offTheme, presets, size, pool: first, review }: { initial: SelectionFilters; empty: SelectionFilters; facets: Facets; theme: Theme; themeOff: boolean; offTheme: string | null; presets: Preset[]; size: number; pool: Pool; review: number }) {
  const [f, setF] = useState(initial), [pool, setPool] = useState<Pool | null>(first), [failed, setFailed] = useState(false), [name, setName] = useState("");
  const draw = useAction(drawShortlist), save = useAction(saveSelectionPreset, { success: "Preset saved." }), changed = useRef(false);
  useEffect(() => {
    if (!changed.current) { changed.current = true; return; }
    const c = new AbortController(), t = setTimeout(async () => {
      try { const r = await fetch("/api/pool", { method: "POST", body: JSON.stringify(f), headers: { "content-type": "application/json" }, signal: c.signal }); if (!r.ok) throw new Error(); setPool(await r.json()); setFailed(false); } catch { if (!c.signal.aborted) setFailed(true); }
    }, 220);
    return () => { clearTimeout(t); c.abort(); };
  }, [f, theme]);
  const relax = (key: string) => {
    if (key === "years") return setF({ ...f, yearFrom: null, yearTo: null });
    if (key === "length") return setF({ ...f, lengthMin: null, lengthMax: null });
    setF({ ...f, [key]: empty[key as keyof SelectionFilters] });
  };
  const touched = JSON.stringify(f) !== JSON.stringify(empty), n = pool?.count ?? 0;
  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0">
        {presets.length > 0 && <div className="mb-6 flex flex-wrap items-center gap-2"><span className="hint">Presets</span>{presets.map((p) => <span key={p.id} className="inline-flex rounded-md bg-raised"><button type="button" className="btn btn-sm" onClick={() => setF({ ...empty, ...p.filters })}>{p.name}</button><ActionButton action={removePreset} input={p.id} small tone="quiet" aria-label={`Delete the preset ${p.name}`}>×</ActionButton></span>)}</div>}
        <SelectionFilterFields value={f} onChange={setF} facets={facets} />
        <div className="mt-6 flex flex-wrap items-end gap-2">
          {touched && <Button tone="quiet" small onClick={() => setF(empty)}>Clear all filters</Button>}
          {touched && <DialogButton label="Save as a preset" small title="Save these filters">{(close) => <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.run({ name, filters: f }); close(); }}><Field label="Name"><input className="field" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoFocus /></Field><Button type="submit" tone="primary">Save</Button></form>}</DialogButton>}
          {save.done && <Note tone="good">{save.done}</Note>}{save.error && <Note tone="error">{save.error.text}</Note>}
        </div>
      </div>
      <aside className="order-first lg:order-none"><div className="panel lg:sticky lg:top-8">
        <p aria-live="polite" aria-atomic className="font-book text-5xl leading-none font-semibold tabular-nums">{n.toLocaleString("en-GB")}<span className="mt-2 block font-sans text-base font-normal text-muted">{n === 1 ? "game could be drawn" : "games could be drawn"}</span></p>
        {failed && <Note tone="error" className="mt-3">The count could not be refreshed.</Note>}
        {theme && <div className="mt-5 border-t pt-4"><p className="font-semibold">{theme.name}</p>{theme.description && <p className="hint">{theme.description}</p>}<ActionButton action={toggleTheme} input={true} small tone="quiet" className="-ml-3">Skip the theme this month</ActionButton></div>}
        {themeOff && offTheme && <div className="mt-5 border-t pt-4"><p className="hint">{offTheme} is switched off for this month.</p><ActionButton action={toggleTheme} input={false} small tone="quiet" className="-ml-3">Use it after all</ActionButton></div>}
        {pool?.count === 0 && <div className="mt-5 border-t pt-4">{pool.suggestions.length ? <><p className="mb-2">Nothing matches all of these. Dropping one would help:</p><ul className="space-y-1">{pool.suggestions.slice(0, 4).map((s) => <li key={s.key}>{s.key === "theme" ? <Link href="/month/themes" className="link">Change the monthly theme ({s.count})</Link> : <button type="button" className="link" onClick={() => relax(s.key)}>{s.label}: {plural(s.count, "game")}</button>}</li>)}</ul></>
          : <p>None of your games can be drawn yet. {review ? "Some are waiting for you to say whether you have played them." : "Add games to your library, or check that they are not marked as played."}</p>}</div>}
        {draw.error && <Note tone="error" className="mt-4">{draw.error.text}</Note>}
        <Button tone="primary" className="mt-6 w-full" disabled={!n || draw.pending} onClick={() => draw.run(f)}>{draw.pending ? "Drawing" : n && n < size ? `Show all ${n}` : `Draw ${size} games`}</Button>
        <p className="hint mt-3">The shortlist is saved as soon as it is drawn. You choose one game from it, and can redraw once this month.</p>
        {review > 0 && <p className="hint mt-3"><Link href="/library/review" className="link">{plural(review, "game")}</Link> {review === 1 ? "is" : "are"} left out because their history is not known.</p>}
      </div></aside>
    </div>
  );
}

export type Candidate = { id: string; snapshot: ShortCandidate; coverUrl: string | null; accent: string | null };
/** The five on the table. They turn over one after another, once per shortlist per device, and never under reduced motion. */
export function Shortlist({ id, candidates, reveal, reroll, eligible }: { id: string; candidates: Candidate[]; reveal: boolean; reroll: { allowed: boolean; reason: string | null }; eligible: number }) {
  const [shown, setShown] = useState<number | null>(null), [open, setOpen] = useState<Candidate | null>(null);
  const choose = useAction(chooseGame), key = `gb-revealed-${id}`;
  useEffect(() => {
    const skip = !reveal || matchMedia("(prefers-reduced-motion: reduce)").matches || localStorage.getItem(key);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- whether to animate depends on this device
    setShown(skip ? candidates.length : 0);
  }, [reveal, key, candidates.length]);
  useEffect(() => {
    if (shown === null) return;
    if (shown >= candidates.length) return localStorage.setItem(key, "1");
    const t = setTimeout(() => setShown(shown + 1), shown ? 900 : 500);
    return () => clearTimeout(t);
  }, [shown, candidates.length, key]);
  const done = shown !== null && shown >= candidates.length;
  const facts = useMemo(() => (c: ShortCandidate) => [c.releaseYear, c.platforms.join(", ")].filter(Boolean).join(" · "), []);
  return (
    <div>
      <div className="mb-6 flex min-h-11 flex-wrap items-center justify-between gap-3"><p className="text-muted">{candidates.length < 5 && eligible <= candidates.length ? `Only ${plural(eligible, "game")} matched, so all of them are here.` : `Drawn at random from ${plural(eligible, "game")}.`}</p>{!done && <Button small onClick={() => setShown(candidates.length)}>Skip the reveal</Button>}</div>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-5">{candidates.map((c, i) => {
        const up = shown !== null && i < shown;
        return <li key={c.id} className={cx("flex gap-4 lg:block", !up && "pointer-events-none")} aria-hidden={!up}>
          {up ? <button type="button" onClick={() => { choose.clear(); setOpen(c); }} aria-label={`Look at ${c.snapshot.title}`} className={cx("block w-28 shrink-0 rounded-md transition-transform hover:-translate-y-1 lg:w-full", !done && "animate-turn")}><Cover game={{ id: c.id, title: c.snapshot.title, coverUrl: c.coverUrl, accent: c.accent }} sizes="(max-width: 64rem) 7rem, 18vw" eager /></button>
            : <span className="block aspect-[2/3] w-28 shrink-0 rounded-md border border-line bg-surface lg:w-full" style={{ background: "linear-gradient(100deg, rgb(0 0 0 / .35) 0 4%, transparent 7%), var(--accent-deep)" }} />}
          <div className={cx("min-w-0 flex-1 lg:mt-3", !up && "invisible")}><h3 className="font-book text-lg leading-snug font-semibold">{c.snapshot.title}</h3><p className="hint">{facts(c.snapshot)}</p><p className="hint">{[c.snapshot.genres.slice(0, 2).join(", "), c.snapshot.ttbMain ? `about ${formatHours(c.snapshot.ttbMain)}` : "length not known"].filter(Boolean).join(" · ")}</p>
            <p className="mt-2 line-clamp-3 text-sm text-muted">{c.snapshot.description}</p>
            <Button small tone="plain" className="mt-3" tabIndex={up ? 0 : -1} onClick={() => { choose.clear(); setOpen(c); }}>Look closer</Button></div></li>;
      })}</ul>
      <div className="mt-10 border-t pt-5">{reroll.allowed ? <Confirm label="Draw a different shortlist" title="Use this month's free reroll?" confirm="Draw again" body="These games go back into the pool and a new shortlist is drawn. You have one reroll a month, and an unused one does not carry over." action={rerollShortlist} input={{}} />
        : <p className="hint">{reroll.reason}</p>}</div>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.snapshot.title ?? ""} wide>{open && <div className="gap-6 sm:flex">
        <Cover game={{ id: open.id, title: open.snapshot.title, coverUrl: open.coverUrl, accent: open.accent }} sizes="14rem" className="mb-4 w-36 shrink-0 sm:w-52" />
        <div className="min-w-0 flex-1"><p className="hint">{facts(open.snapshot)}</p><p className="hint">{open.snapshot.genres.join(", ")}</p><p className="mt-1">{open.snapshot.ttbMain ? `Takes about ${formatHours(open.snapshot.ttbMain)} to finish` : "Length not known"}</p>
          {open.snapshot.description && <p className="mt-4 text-muted">{open.snapshot.description}{open.snapshot.description.length >= 400 ? "…" : ""}</p>}
          <LinkButton href={`/games/${open.id}`} small tone="quiet" className="mt-2 -ml-3">Open its page</LinkButton>
          <div className="mt-5 border-t pt-5"><p>Choosing it makes it your Game of the Month. Changing your mind later costs your free reroll or some coins.</p>{choose.error && <Note tone="error" className="mt-3">{choose.error.text}</Note>}
            <div className="mt-4 flex flex-wrap gap-2"><Button tone="primary" disabled={choose.pending} onClick={() => choose.run(open.id)}>{choose.pending ? "Choosing" : "Choose this game"}</Button><Button tone="quiet" onClick={() => setOpen(null)}>Back to the shortlist</Button></div></div></div></div>}</Dialog>
    </div>
  );
}
