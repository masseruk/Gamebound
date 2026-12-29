import Link from "next/link";
import { formatMinutes } from "@/lib/format";
import { ABANDON_REASONS } from "@/lib/labels";
import { formatDate } from "@/lib/time";
import type { MonthRow } from "@/modules/stats/service";
import { Cover } from "./game";

const LABEL: Record<string, string> = { active: "Being played", completed: "Completed", abandoned: "Abandoned", stopped: "Stopped", rerolled: "Rerolled", unfinished: "Unfinished when the month ended" };
/** Every game a month held, including the ones that did not last. */
export function AttemptList({ attempts, tz }: { attempts: MonthRow["attempts"]; tz: string }) {
  return <ul className="divide-y border-y">{attempts.map((a) => <li key={a.id} className="flex items-center gap-5 py-4"><Link href={`/games/${a.gameId}`} tabIndex={-1} aria-hidden className="block w-14 shrink-0"><Cover game={{ id: a.gameId, title: a.title, coverUrl: a.coverUrl, accent: a.accent }} sizes="4rem" className={a.status === "completed" || a.status === "active" ? "" : "opacity-60"} /></Link>
    <div className="min-w-0 flex-1"><Link href={`/games/${a.gameId}`} className="font-book text-lg font-semibold hover:text-accent">{a.title}</Link><p className="hint">{LABEL[a.status]}{a.endedAt ? ` on ${formatDate(new Date(a.endedAt), tz, "d LLLL")}` : ""}, chosen on {formatDate(new Date(a.selectedAt), tz, "d LLLL")}</p>{a.reason && <p className="hint">{ABANDON_REASONS[a.reason as keyof typeof ABANDON_REASONS]}</p>}</div>
    <p className="text-right text-sm tabular-nums">{a.minutes ? formatMinutes(a.minutes) : ""}{a.rating !== null && <span className="block font-semibold">{a.rating}/10</span>}</p></li>)}</ul>;
}
