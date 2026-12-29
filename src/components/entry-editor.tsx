"use client";
import { Maximize2, Minimize2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { discardDraft, publishEntry } from "@/app/actions/journal";
import type { DraftPayload } from "@/modules/journal/service";
import type { RichDoc } from "@/modules/journal/doc";
import { formatMinutes, plural } from "@/lib/format";
import { AchievementCard } from "./achievement-card";
import { Confirm } from "./dialog";
import { shotUrl } from "./game";
import { DurationField, GamePicker, TagInput, type PickedGame } from "./pickers";
import { RichEditor, type CardData, type EditorHandle } from "./rich-editor";
import { Button, Field, Note, cx } from "./ui";
import { useAction } from "./use-action";

type Local = { entryId: string | null; payload: DraftPayload; savedAt: string };
type Context = { shots: { id: string; width: number; height: number; caption: string | null }[]; sinceEntry: boolean; achievements: (CardData & { estimated: boolean })[]; playthroughs: { id: string; label: string }[]; challenges: { id: string; label: string }[]; minutes: number };
const PREFIX = "gb-draft-", empty = (d: RichDoc) => !d.content?.some((n) => n.type !== "paragraph" || n.content?.length);
/** What is typed is kept in this browser at once and on the server a moment later. The local copy goes only when the server has confirmed. */
const store = { put: (id: string, v: Local) => { try { localStorage.setItem(PREFIX + id, JSON.stringify(v)); } catch { /* storage is full or blocked; the server copy still works */ } }, drop: (id: string) => { try { localStorage.removeItem(PREFIX + id); } catch { /* as above */ } },
  all: () => { const out: [string, Local][] = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(PREFIX)) out.push([k.slice(PREFIX.length), JSON.parse(localStorage.getItem(k)!)]); } } catch { /* unreadable copies are ignored */ } return out; } };

export function EntryEditor(props: { draftId: string; entryId: string | null; initial: DraftPayload; game: PickedGame | null; cards: CardData[]; tags: string[]; expectedUpdatedAt: string | null; now: string; hasDraft: boolean }) {
  // Recovering another draft starts the editor afresh with that draft's content.
  const [use, setUse] = useState<{ draftId: string; initial: DraftPayload; game: PickedGame | null; recovered: boolean }>({ draftId: props.draftId, initial: props.initial, game: props.game, recovered: false }), [found, setFound] = useState<[string, Local] | null>(null);
  useEffect(() => { const lost = store.all().filter(([, v]) => v.entryId === props.entryId).sort((a, b) => b[1].savedAt.localeCompare(a[1].savedAt))[0]; if (lost) setFound(lost); /* eslint-disable-line react-hooks/set-state-in-effect -- browser storage can only be read here */ }, [props.entryId]);
  return <>{found && <div className="mb-6 rounded-md bg-surface p-4"><p><strong>Unsaved writing was found on this device.</strong> It did not reach the server{found[1].payload.title ? `: "${found[1].payload.title}"` : ""}, from {new Date(found[1].savedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.</p><div className="mt-3 flex gap-2"><Button small tone="primary" onClick={() => { const [id, v] = found; setUse({ draftId: id, initial: v.payload, game: v.payload.gameId ? { id: v.payload.gameId, title: v.payload.gameTitle ?? "This game" } : null, recovered: true }); setFound(null); }}>Recover it</Button><Button small tone="quiet" onClick={() => { store.drop(found[0]); setFound(null); }}>Throw it away</Button></div></div>}
    <Form key={use.draftId + use.recovered} {...props} {...use} /></>;
}

function Form({ draftId, entryId, initial, game: g, cards, tags, expectedUpdatedAt, now, hasDraft, recovered }: Parameters<typeof EntryEditor>[0] & { recovered: boolean }) {
  const [v, setV] = useState<DraftPayload>(initial), [game, setGame] = useState(g), [save, setSave] = useState<{ state: "idle" | "saving" | "saved" | "offline"; at?: string }>({ state: "idle" }), [full, setFull] = useState(false), [ctx, setCtx] = useState<Context | null>(null), [handle, setHandle] = useState<EditorHandle | null>(null), [used, setUsed] = useState<Set<string>>(new Set());
  const router = useRouter(), latest = useRef(v), dirty = useRef(recovered), timer = useRef<ReturnType<typeof setTimeout>>(undefined), finished = useRef(false), version = useRef(0);
  const publish = useAction(publishEntry, { onDone: (id) => { finished.current = true; clearTimeout(timer.current); store.drop(draftId); router.push(`/journal/${id}`); } });

  const again = useRef<() => void>(() => undefined);
  const push = useCallback(async (leaving = false) => {
    if (!dirty.current || finished.current) return;
    const sent = version.current; clearTimeout(timer.current);
    if (!leaving) setSave({ state: "saving" });
    try {
      const body = JSON.stringify({ draftId, entryId, payload: latest.current });
      const r = await fetch("/api/draft", { method: "PUT", body, headers: { "content-type": "application/json" }, keepalive: leaving && body.length < 60_000 });
      if (!r.ok) throw new Error();
      if (sent === version.current) { dirty.current = false; store.drop(draftId); }
      setSave({ state: "saved", at: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) });
    } catch { if (!leaving) { setSave({ state: "offline" }); timer.current = setTimeout(() => again.current(), 10_000); } }
  }, [draftId, entryId]);
  const set = useCallback((p: Partial<DraftPayload>) => {
    latest.current = { ...latest.current, ...p }; setV(latest.current); dirty.current = true; version.current++;
    store.put(draftId, { entryId, payload: latest.current, savedAt: new Date().toISOString() });
    clearTimeout(timer.current); timer.current = setTimeout(() => push(), 1200);
  }, [draftId, entryId, push]);
  useEffect(() => {
    again.current = () => void push();
    if (recovered) again.current();
    const hide = () => { if (document.visibilityState === "hidden") push(true); }, back = () => push(), warn = (e: BeforeUnloadEvent) => { if (dirty.current && !finished.current) e.preventDefault(); };
    document.addEventListener("visibilitychange", hide); window.addEventListener("online", back); window.addEventListener("beforeunload", warn);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("online", back); window.removeEventListener("beforeunload", warn); push(true); clearTimeout(timer.current); };
  }, [push, recovered]);
  const gameId = game?.id ?? null;
  useEffect(() => { if (!gameId) return; const c = new AbortController(); fetch(`/api/games/${gameId}/context`, { signal: c.signal }).then((r) => (r.ok ? r.json() : null)).then((d) => d && setCtx(d)).catch(() => undefined); return () => c.abort(); }, [gameId]);
  useEffect(() => { if (!full) return; document.body.style.overflow = "hidden"; const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setFull(false); }; addEventListener("keydown", esc); return () => { document.body.style.overflow = ""; removeEventListener("keydown", esc); }; }, [full]);
  const chooseGame = (x: PickedGame | null) => { setGame(x); setCtx(null); set({ gameId: x?.id ?? null, gameTitle: x?.title ?? null, playthroughId: undefined, challengeId: undefined }); };
  const finish = () => publish.run({ ...latest.current, id: entryId ?? undefined, draftId, title: latest.current.title || null, progress: latest.current.progress || null, expectedUpdatedAt, gameTitle: undefined });
  const mark = (ids: string[]) => setUsed((u) => new Set([...u, ...ids])), info = gameId ? ctx : null, shots = info?.shots.filter((s) => !used.has(s.id)).slice(0, 12) ?? [], ach = info?.achievements.filter((a) => !used.has(a.id)) ?? [];
  const state = save.state === "saving" ? "Saving" : save.state === "saved" ? `Draft saved at ${save.at}` : save.state === "offline" ? "Kept on this device. Waiting for the server" : hasDraft || recovered ? "Continuing your draft" : "";
  const conflict = publish.error?.code === "conflict";
  return <div className={cx(full && "fixed inset-0 z-50 overflow-y-auto bg-ground px-4 py-4 sm:px-8")}><h1 className="sr-only">{entryId ? "Edit entry" : "New entry"}</h1><div className={cx("grid gap-x-14 gap-y-8", full ? "mx-auto max-w-3xl" : "xl:grid-cols-[minmax(0,46rem)_20rem]")}>
    <div className="min-w-0">
      <div className="mb-4 flex min-h-11 flex-wrap items-center gap-2"><Button tone="primary" disabled={publish.pending} onClick={finish}>{publish.pending ? "Saving" : entryId ? "Save changes" : "Save to journal"}</Button><Button tone="quiet" onClick={() => { dirty.current = true; push(); }}>Save draft</Button><span role="status" className={cx("text-sm", save.state === "offline" ? "text-warn" : "text-muted")}>{state}</span>
        <Button tone="quiet" className="ml-auto" onClick={() => setFull(!full)} aria-pressed={full} aria-label={full ? "Leave full screen" : "Write in full screen"}>{full ? <Minimize2 size={18} aria-hidden /> : <Maximize2 size={18} aria-hidden />}</Button></div>
      {publish.error && <Note tone="error" className="mb-4">{publish.error.text}{conflict && <> <a className="link" href={`/journal/${entryId}`} target="_blank">See the other version</a></>}</Note>}
      <textarea aria-label="Title" rows={1} placeholder="Title" maxLength={300} value={v.title} onChange={(e) => set({ title: e.target.value.replace(/\n/g, "") })} className="title field-sizing-content w-full resize-none bg-transparent outline-none placeholder:text-muted" />
      <RichEditor initial={initial.content} onChange={(content) => set({ content })} gameId={gameId} cards={cards} placeholder="What happened? What did you think?" label="Your entry" handle={setHandle} />
    </div>
    {!full && <aside className="space-y-7 border-t pt-7 xl:border-0 xl:pt-0">
      <GamePicker value={game} onChange={chooseGame} />
      <Field label="About when" hint="You can write about any time in the past. The date you write it is kept separately."><input type="datetime-local" className="field" max={now} value={v.entryAt} onChange={(e) => e.target.value && set({ entryAt: e.target.value })} required /></Field>
      {ach.length > 0 && <section><h2 className="font-semibold">{plural(ach.length, "achievement")} {info?.sinceEntry ? "since your last entry" : "in the last 30 days"}</h2><ul className="mt-3 space-y-2">{ach.slice(0, 4).map((a) => <li key={a.id}><button type="button" className="block w-full rounded-md text-left hover:brightness-125" aria-label={`Add ${a.name} to the entry`} onClick={() => { handle?.addAchievements([a]); mark([a.id]); }}><AchievementCard a={a} /></button></li>)}</ul>{ach.length > 1 && <Button small className="mt-2" onClick={() => { handle?.addAchievements(ach); mark(ach.map((a) => a.id)); }}>Add all {ach.length}</Button>}{ach.some((a) => a.estimated) && <p className="hint mt-2">Some unlock dates are estimates.</p>}</section>}
      {shots.length > 0 && <section><h2 className="font-semibold">Recent screenshots</h2><p className="hint">Select one to add it.</p><ul className="mt-3 grid grid-cols-3 gap-2">{shots.map((s) => <li key={s.id}><button type="button" aria-label={`Add ${s.caption ?? "screenshot"} to the entry`} onClick={() => { handle?.addShots([s.id]); mark([s.id]); }} className="block w-full overflow-hidden rounded-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={shotUrl(s.id, 320)} alt="" loading="lazy" className="aspect-video w-full bg-raised object-cover hover:brightness-125" /></button></li>)}</ul></section>}
      <TagInput label="Tags" value={v.tags} onChange={(t) => set({ tags: t })} suggestions={tags} />
      <details className="border-t pt-4" open={!!(v.progress || v.sessionMinutes || v.playtimeMinutes)}><summary className="font-semibold">Progress and details</summary><div className="mt-4 space-y-5">
        <Field label="Where you are"><input className="field" maxLength={300} value={v.progress} onChange={(e) => set({ progress: e.target.value })} placeholder="Chapter 4, level 22" /></Field><DurationField label="This session" value={v.sessionMinutes} onChange={(sessionMinutes) => set({ sessionMinutes })} hint="Only noted on the entry. Record a session on the game to count the time." />
        <div><DurationField label="Total playtime at this point" value={v.playtimeMinutes} onChange={(playtimeMinutes) => set({ playtimeMinutes })} />{info && info.minutes > 0 && v.playtimeMinutes === null && <Button small tone="quiet" className="-ml-3" onClick={() => set({ playtimeMinutes: info.minutes })}>Use {formatMinutes(info.minutes)}</Button>}</div>
        {info && info.playthroughs.length > 1 && <Field label="Playthrough"><select className="field" value={v.playthroughId ?? ""} onChange={(e) => set({ playthroughId: e.target.value || undefined })}><option value="">Worked out from the date</option>{info.playthroughs.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>}
        {info && info.challenges.length > 0 && <Field label="Game of the Month"><select className="field" value={v.challengeId === null ? "none" : v.challengeId ?? ""} onChange={(e) => set({ challengeId: e.target.value === "none" ? null : e.target.value || undefined })}><option value="">Worked out from the date</option>{info.challenges.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}<option value="none">Not part of a challenge</option></select></Field>}</div></details>
      {!empty(v.content) || v.title || hasDraft ? <Confirm label={entryId ? "Discard these changes" : "Discard draft"} small tone="quiet" className="-ml-3" title="Discard this draft?" body={entryId ? "The entry stays as it was before you started editing." : "What you have written here will be gone."} confirm="Discard" action={discardDraft} input={draftId} onDone={() => { finished.current = true; clearTimeout(timer.current); store.drop(draftId); router.push(entryId ? `/journal/${entryId}` : "/journal"); }} /> : null}
    </aside>}</div></div>;
}
