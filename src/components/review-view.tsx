import type { Review } from "@/db/schema";
import { RATING_CATEGORIES } from "@/lib/labels";
import { Lightbox } from "./lightbox";
import { loadRefs, RichDocView } from "./rich-doc";
import { shotsByIds } from "@/modules/screenshots/service";

export async function ReviewView({ review: r, userId }: { review: Review; userId: string }) {
  const [refs, [shot]] = await Promise.all([loadRefs(userId, [r.body]), r.favouriteScreenshotId ? shotsByIds(userId, [r.favouriteScreenshotId]) : []]);
  const rated = Object.entries(RATING_CATEGORIES).filter(([k]) => r.ratings[k] !== undefined);
  const parts = ([["What I liked", r.liked], ["What I did not", r.disliked], ["Favourite moments", r.favouriteMoments]] as const).filter(([, v]) => v);
  return <div className="space-y-6">
    {r.overall !== null && <p className="font-book text-5xl font-semibold tabular-nums">{r.overall}<span className="text-xl text-muted">/10</span></p>}
    {rated.length > 0 && <dl className="grid max-w-lg gap-2">{rated.map(([k, l]) => <div key={k} className="grid grid-cols-[11rem_1fr_2.5rem] items-center gap-3"><dt className="text-sm text-muted">{l}</dt><dd aria-hidden className="h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-accent" style={{ width: `${r.ratings[k] * 10}%` }} /></dd><dd className="text-right font-semibold tabular-nums">{r.ratings[k]}</dd></div>)}</dl>}
    {r.body?.content?.length ? <RichDocView doc={r.body} refs={refs} /> : null}
    {parts.map(([l, v]) => <div key={l}><h3 className="font-semibold">{l}</h3><p className="mt-1 max-w-[66ch] font-book text-lg whitespace-pre-line text-muted">{v}</p></div>)}
    {(r.wouldRecommend !== null || r.wouldReplay !== null) && <p className="text-muted">{[r.wouldRecommend !== null && (r.wouldRecommend ? "Would recommend it" : "Would not recommend it"), r.wouldReplay !== null && (r.wouldReplay ? "would play it again" : "would not play it again")].filter(Boolean).join(", ")}.</p>}
    {shot && <div className="max-w-xl"><Lightbox shots={[{ id: shot.id, width: shot.width, height: shot.height, caption: shot.caption ?? "Favourite screenshot", name: shot.originalFilename }]} /></div>}
  </div>;
}
