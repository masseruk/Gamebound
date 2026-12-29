"use client";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cx } from "./ui";

export type LightShot = { id: string; width: number; height: number; caption: string; name: string; spoiler?: boolean };
const url = (id: string, w: number) => `/api/shots/${id}?w=${w}`;

/** One picture at reading width, or several in rows of equal height. Either opens full screen. */
export function Lightbox({ shots, full }: { shots: LightShot[]; full?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const ref = useRef<HTMLDialogElement>(null);
  const step = useCallback((d: number) => setAt((i) => (i === null ? i : (i + d + shots.length) % shots.length)), [shots.length]);
  useEffect(() => { if (at !== null && !ref.current?.open) ref.current?.showModal(); }, [at]);
  const cur = at === null ? null : shots[at], one = shots.length === 1;
  const open = (i: number) => (shots[i].spoiler && !shown.has(shots[i].id) ? setShown(new Set([...shown, shots[i].id])) : setAt(i));
  return <>
    <div className={one ? undefined : "flex flex-wrap gap-2"}>
      {shots.map((s, i) => {
        const hidden = s.spoiler && !shown.has(s.id), ratio = s.width / s.height;
        return <figure key={s.id} className={cx(one && full && "lg:-mr-24 xl:-mr-56")} style={one ? undefined : { flexGrow: ratio * 10, flexBasis: `${ratio * 170}px`, maxWidth: `${ratio * 340}px` }}>
          <button type="button" onClick={() => open(i)} aria-label={hidden ? "Show a screenshot marked as a spoiler" : `Open screenshot${s.caption ? `: ${s.caption}` : ""}`} className="relative block w-full overflow-hidden rounded-md bg-raised" style={{ aspectRatio: ratio }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {!hidden && <img src={url(s.id, one ? 960 : 640)} srcSet={(one ? [640, 960, 1920] : [320, 640]).map((w) => `${url(s.id, w)} ${w}w`).join(", ")} sizes={one ? (full ? "min(100vw, 72rem)" : "min(100vw, 44rem)") : "(max-width: 40rem) 60vw, 24rem"} alt={s.caption} width={s.width} height={s.height} loading="lazy" decoding="async" className="size-full object-cover" />}
            {hidden && <span className="absolute inset-0 grid place-items-center text-sm text-muted">Spoiler. Select to show.</span>}
          </button>
          {one && s.caption && <figcaption className="hint mt-2 font-sans">{s.caption}</figcaption>}
        </figure>;
      })}
    </div>
    <dialog ref={ref} aria-label="Screenshot" onClose={() => setAt(null)} onKeyDown={(e) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); }} className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/95 p-0 font-sans text-text">
      {cur && <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 px-3 py-2"><span className="hint tabular-nums">{one ? "" : `${at! + 1} of ${shots.length}`}</span><span className="flex gap-1">
          <a href={`/api/shots/${cur.id}?download`} aria-label="Download the original" className="grid size-11 place-items-center rounded-md hover:bg-raised"><Download size={20} aria-hidden /></a>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="grid size-11 place-items-center rounded-md hover:bg-raised"><X size={22} aria-hidden /></button></span></div>
        <div className="relative min-h-0 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={cur.id} src={url(cur.id, 1920)} alt={cur.caption} className="absolute inset-0 size-full object-contain" />
          {!one && <><button type="button" onClick={() => step(-1)} aria-label="Previous screenshot" className="absolute top-1/2 left-2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-ground/80"><ChevronLeft aria-hidden /></button><button type="button" onClick={() => step(1)} aria-label="Next screenshot" className="absolute top-1/2 right-2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-ground/80"><ChevronRight aria-hidden /></button></>}
        </div>
        <p className="min-h-12 px-4 py-3 text-center">{cur.caption}</p>
      </div>}
    </dialog>
  </>;
}
