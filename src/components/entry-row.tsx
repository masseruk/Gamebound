import Link from "next/link";
import { formatDate } from "@/lib/time";
import type { EntryListItem } from "@/modules/journal/service";
import { Cover, shotUrl } from "./game";
import { cx } from "./ui";

/** An entry in a list: the picture it carries, or its game, beside its opening lines. */
export function EntryRow({ item: { entry: e, gameTitle, coverUrl, accent, firstShot }, tz, compact }: { item: EntryListItem; tz: string; compact?: boolean }) {
  return (
    <article className="group relative flex gap-5 py-6 first:pt-0">
      <div className="min-w-0 flex-1">
        <p className="hint">{formatDate(e.entryAt, tz, "ccc d LLLL yyyy")}{e.retrospective && <span title={`Written ${formatDate(e.createdAt, tz)}`}>, looking back</span>}</p>
        <h3 className={cx("mt-1 font-book leading-snug font-semibold group-hover:text-accent", compact ? "text-lg" : "text-xl sm:text-2xl")}><Link href={`/journal/${e.id}`} className="after:absolute after:inset-0">{e.title ?? (gameTitle ? `On ${gameTitle}` : "Untitled")}</Link></h3>
        {e.title && gameTitle && <p className="mt-0.5 text-sm text-muted">{gameTitle}</p>}
        <p className={cx("mt-2 font-book text-muted", compact ? "line-clamp-2" : "line-clamp-3 max-w-[66ch]")}>{e.contentText}</p>
      </div>
      {firstShot ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shotUrl(firstShot, 480)} alt="" loading="lazy" className={cx("aspect-video shrink-0 self-start rounded-md bg-raised object-cover", compact ? "w-28" : "w-28 sm:w-56")} />
      ) : e.gameId && gameTitle && !compact ? <Cover game={{ id: e.gameId, title: gameTitle, coverUrl, accent }} sizes="5rem" className="hidden w-20 shrink-0 self-start sm:block" /> : null}
    </article>
  );
}
