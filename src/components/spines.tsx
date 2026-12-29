import Link from "next/link";
import { accessibleAccent } from "@/lib/colour";
import { OUTCOME_LABEL, type MonthOutcome } from "@/lib/labels";
import { monthLabel, type MonthKey } from "@/lib/time";
import { cx } from "./ui";

export type Spine = { month: MonthKey; outcome: MonthOutcome; title: string | null; accent: string | null; untracked?: boolean };

/** A year as twelve books on a shelf. Finished games stand tall and full-coloured; the rest are shorter, hollow or missing. */
export function SpineShelf({ spines, compact }: { spines: Spine[]; compact?: boolean }) {
  return (
    <ol className={cx("grid grid-cols-12 items-end gap-1 border-b-4 border-raised sm:gap-2", compact ? "h-44" : "h-64")} aria-label="Games of the Month by month">
      {spines.map((s, i) => {
        const c = accessibleAccent(s.accent ?? "#8a8d92"), label = `${monthLabel(s.month)}: ${s.title ? `${s.title}, ` : ""}${s.untracked ? "not tracked" : OUTCOME_LABEL[s.outcome].toLowerCase()}`;
        const height = { completed: "100%", current: "92%", unfinished: "80%", abandoned: "66%", skipped: "20%", future: "20%" }[s.outcome];
        const solid = s.outcome === "completed", tinted = s.outcome === "unfinished" || s.outcome === "current";
        const style = { height, animationDelay: `${i * 35}ms`, ...(solid ? { background: c.accent, color: c.ink } : tinted ? { background: c.deep, borderColor: c.accent } : s.outcome === "abandoned" ? { background: `repeating-linear-gradient(135deg, ${c.deep} 0 6px, transparent 6px 12px)`, borderColor: c.accent } : {}) };
        const body = <>
          {s.title && <span aria-hidden className="min-h-0 flex-1 truncate font-book text-xs font-semibold [writing-mode:vertical-rl] sm:text-sm">{s.title}</span>}
          <span aria-hidden className="shrink-0 text-[0.7rem] font-semibold">{monthLabel(s.month, "LLLLL")}</span></>;
        const box = cx("flex w-full animate-spine flex-col items-center justify-end gap-2 overflow-hidden rounded-t-sm border px-0.5 pt-2 pb-1", !solid && !tinted && s.outcome !== "abandoned" && "border-dashed border-edge text-muted", solid && "border-transparent", s.outcome === "current" && "border-2");
        return <li key={s.month} className="flex h-full items-end">{s.outcome === "future" ? <span className={box} style={style} role="img" aria-label={label}>{body}</span> : <Link href={s.outcome === "current" ? "/month" : `/month/${s.month.slice(0, 7)}`} title={label} className={cx(box, "transition-[filter] hover:brightness-115")} style={style}>{body}<span className="sr-only">{label}</span></Link>}</li>;
      })}
    </ol>
  );
}
