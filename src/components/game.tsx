import Link from "next/link";
import type { CSSProperties } from "react";
import { accessibleAccent } from "@/lib/colour";
import { formatHours } from "@/lib/format";
import type { GameCardData } from "@/modules/library/service";
import { STATUS_LABEL } from "@/lib/labels";
import { cx } from "./ui";

/** Changes when the artwork does, so the picture itself can be cached for good. */
export function artVersion(url: string | null | undefined) {
  let h = 5381;
  for (const c of url ?? "") h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
export const artUrl = (id: string, kind: "cover" | "banner", w: number, url: string | null | undefined) => `/api/art/${id}/${kind}?w=${w}&v=${artVersion(url)}`;
export const shotUrl = (id: string, w?: number) => `/api/shots/${id}${w ? `?w=${w}` : ""}`;
export const accentVars = (hex: string | null | undefined) => { const a = accessibleAccent(hex ?? "#7fbfae"); return { "--accent": a.accent, "--accent-ink": a.ink, "--accent-deep": a.deep } as CSSProperties; };

/** With no artwork, or while it loads, the game is a cloth-bound book with its title on the front. */
export function Cover({ game, sizes, className, eager }: { game: { id: string; title: string; coverUrl: string | null; accent?: string | null }; sizes: string; className?: string; eager?: boolean }) {
  const deep = accessibleAccent(game.accent ?? "#7fbfae").deep;
  return (
    <span className={cx("relative block aspect-[2/3] overflow-hidden rounded-md bg-raised", className)} style={{ background: `linear-gradient(100deg, rgb(0 0 0 / .35) 0 4%, transparent 7%), ${deep}`, containerType: "inline-size" }}>
      <span aria-hidden className="cover-title absolute inset-0 flex items-end p-[9cqw] font-book text-[clamp(0.7rem,12cqw,1.6rem)] leading-tight font-semibold text-text/90"><span className="line-clamp-5">{game.title}</span></span>
      {/* eslint-disable-next-line @next/next/no-img-element -- resized and cached by /api/art, which needs the session */}
      {game.coverUrl && <img src={artUrl(game.id, "cover", 320, game.coverUrl)} srcSet={[160, 320, 480, 640].map((w) => `${artUrl(game.id, "cover", w, game.coverUrl)} ${w}w`).join(", ")} sizes={sizes} alt="" loading={eager ? "eager" : "lazy"} decoding="async" className="absolute inset-0 size-full object-cover text-transparent" />}
    </span>
  );
}

/** Wide artwork behind a page heading, fading into the page so text on it stays readable. */
export function Backdrop({ game, tall }: { game: { id: string; bannerUrl: string | null; coverUrl: string | null }; tall?: boolean }) {
  const kind = game.bannerUrl ? "banner" : "cover", url = game.bannerUrl ?? game.coverUrl;
  return (
    <div aria-hidden className={cx("pointer-events-none absolute inset-x-0 top-0 overflow-hidden", tall ? "h-[min(78vh,46rem)]" : "h-[24rem]")} style={{ background: "linear-gradient(to bottom, var(--accent-deep), var(--color-ground))" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={artUrl(game.id, kind, 1280, url)} srcSet={[640, 1280, 1920].map((w) => `${artUrl(game.id, kind, w, url)} ${w}w`).join(", ")} sizes="100vw" alt="" fetchPriority="high" className={cx("size-full object-cover object-[50%_25%] opacity-70", kind === "cover" && "scale-110 blur-2xl")} />}
      <div className="absolute inset-0" style={{ background: "linear-gradient(to bottom, rgb(20 21 22 / .3), rgb(20 21 22 / .62) 45%, var(--color-ground) 96%), linear-gradient(to right, rgb(20 21 22 / .6), transparent 70%)" }} />
    </div>
  );
}

export function GameCard({ game, sizes }: { game: GameCardData; sizes: string }) {
  return (
    <Link href={`/games/${game.id}`} className="group block rounded-md">
      <Cover game={game} sizes={sizes} className={cx("shadow-[0_2px_8px_rgb(0_0_0/.35)] transition-transform duration-200 group-hover:-translate-y-1", !game.owned && "opacity-60 grayscale")} />
      <span className="mt-2 line-clamp-2 block text-[0.95rem] leading-snug font-semibold group-hover:text-accent">{game.title}</span>
      <span className="hint block truncate">{[game.releaseYear, game.rating !== null ? `${game.rating}/10` : game.minutes ? formatHours(game.minutes) : STATUS_LABEL[game.status]].filter(Boolean).join(" · ")}</span>
    </Link>
  );
}
