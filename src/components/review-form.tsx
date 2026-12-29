"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { removeReview, writeReview } from "@/app/actions/play";
import { RATING_CATEGORIES } from "@/lib/labels";
import type { RichDoc } from "@/modules/journal/doc";
import { Confirm } from "./dialog";
import { shotUrl } from "./game";
import { RichEditor, type CardData } from "./rich-editor";
import { Button, Field, LinkButton, Note, cx } from "./ui";
import { useAction } from "./use-action";

export type ReviewValues = { id?: string; playthroughId: string | null; overall: number | null; ratings: Record<string, number>; body: RichDoc | null; favouriteMoments: string | null; liked: string | null; disliked: string | null; wouldRecommend: boolean | null; wouldReplay: boolean | null; favouriteScreenshotId: string | null };
/** A slider in half points. "Not rated" is a state of its own, never zero. */
function Rating({ label, value, onChange, big }: { label: string; value: number | null; onChange: (v: number | null) => void; big?: boolean }) {
  return <div className={cx("grid items-center gap-x-4", big ? "grid-cols-[1fr_auto]" : "grid-cols-[1fr_auto] sm:grid-cols-[12rem_1fr_7.5rem]")}><span className={cx(big ? "col-span-2 mb-1 font-semibold" : "text-muted")} aria-hidden>{label}</span><input type="range" min={0} max={10} step={0.5} value={value ?? 5} onChange={(e) => onChange(Number(e.target.value))} onClick={(e) => value === null && onChange(Number(e.currentTarget.value))} aria-label={label} aria-valuetext={value === null ? "Not rated" : `${value} out of 10`} className={cx("h-11 w-full", !big && "order-last col-span-2 sm:order-none sm:col-span-1", value === null && "opacity-45")} style={{ accentColor: "var(--accent)" }} /><span className="flex items-center justify-end gap-2"><span className={cx("font-semibold tabular-nums", big ? "w-20 text-right font-book text-4xl" : "w-8 text-right", value === null && "text-muted")}>{value ?? "–"}</span>{value !== null ? <button type="button" className="btn btn-quiet btn-sm !px-2" onClick={() => onChange(null)} aria-label={`Clear ${label}`}>Clear</button> : <span className="w-14" />}</span></div>;
}
export function ReviewForm({ gameId, initial, playthroughs, shots, cards }: { gameId: string; initial: ReviewValues; playthroughs: { id: string; label: string }[]; shots: { id: string; caption: string | null }[]; cards: CardData[] }) {
  const [v, setV] = useState(initial), router = useRouter(), set = (p: Partial<ReviewValues>) => setV((o) => ({ ...o, ...p })), a = useAction(writeReview, { onDone: () => router.push(`/games/${gameId}`) });
  const yes = (k: "wouldRecommend" | "wouldReplay", label: string) => <fieldset><legend className="mb-1.5 text-sm font-semibold">{label}</legend><div className="flex gap-2">{([["Yes", true], ["No", false]] as const).map(([l, x]) => <Button key={l} small className="min-h-11 min-w-16" tone={v[k] === x ? "primary" : "plain"} aria-pressed={v[k] === x} onClick={() => set({ [k]: v[k] === x ? null : x })}>{l}</Button>)}</div></fieldset>;
  return <form className="max-w-3xl space-y-10" onSubmit={(e) => { e.preventDefault(); a.run({ ...v, gameId }); }}>
    {playthroughs.length > 1 && <Field label="Which playthrough?"><select className="field max-w-72" value={v.playthroughId ?? ""} disabled={!!v.id} onChange={(e) => set({ playthroughId: e.target.value || null })}><option value="">The game in general</option>{playthroughs.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>}
    <Rating big label="Overall" value={v.overall} onChange={(overall) => set({ overall })} />
    <fieldset className="space-y-1"><legend className="mb-3"><span className="font-semibold">By category</span><span className="hint block">Rate only what matters. The overall score is yours to set and is not worked out from these.</span></legend>{Object.entries(RATING_CATEGORIES).map(([k, l]) => <Rating key={k} label={l} value={v.ratings[k] ?? null} onChange={(n) => setV((o) => { const r = { ...o.ratings }; if (n === null) delete r[k]; else r[k] = n; return { ...o, ratings: r }; })} />)}</fieldset>
    <div><h2 className="font-semibold">Review</h2><div className="mt-2 border-b pb-4"><RichEditor short initial={initial.body} onChange={(body) => set({ body })} gameId={gameId} cards={cards} placeholder="What will you remember about it?" label="Review" /></div></div>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="What you liked"><textarea rows={4} className="field" value={v.liked ?? ""} onChange={(e) => set({ liked: e.target.value })} /></Field><Field label="What you did not"><textarea rows={4} className="field" value={v.disliked ?? ""} onChange={(e) => set({ disliked: e.target.value })} /></Field><Field label="Favourite moments" className="sm:col-span-2"><textarea rows={3} className="field" value={v.favouriteMoments ?? ""} onChange={(e) => set({ favouriteMoments: e.target.value })} /></Field></div>
    <div className="flex flex-wrap gap-10">{yes("wouldRecommend", "Would you recommend it?")}{yes("wouldReplay", "Would you play it again?")}</div>
    {shots.length > 0 && <fieldset><legend className="mb-2 text-sm font-semibold">Favourite screenshot</legend><div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-5">{shots.map((s) => <button key={s.id} type="button" aria-pressed={v.favouriteScreenshotId === s.id} aria-label={s.caption ?? "Screenshot"} onClick={() => set({ favouriteScreenshotId: v.favouriteScreenshotId === s.id ? null : s.id })} className={cx("overflow-hidden rounded-sm", v.favouriteScreenshotId === s.id && "outline-3 outline-accent")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shotUrl(s.id, 320)} alt="" loading="lazy" className="aspect-video w-full bg-raised object-cover" /></button>)}</div></fieldset>}
    {a.error && <Note tone="error">{a.error.text}</Note>}
    <div className="flex flex-wrap gap-2 border-t pt-5"><Button type="submit" tone="primary" disabled={a.pending}>{a.pending ? "Saving" : "Save review"}</Button><LinkButton href={`/games/${gameId}`} tone="quiet">Cancel</LinkButton>{v.id && <span className="ml-auto"><Confirm label="Delete review" tone="quiet" title="Delete this review?" body="The ratings and text will be gone. The completion stays." confirm="Delete" action={removeReview} input={v.id} onDone={() => router.push(`/games/${gameId}`)} /></span>}</div></form>;
}
