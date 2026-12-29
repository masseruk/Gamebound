import { BookOpen, Check, Clock } from "lucide-react";
import Link from "next/link";
import { formatMinutes } from "@/lib/format";
import { monthLabel } from "@/lib/time";
import type { DayEvent } from "@/modules/calendar/service";

const ICON = { session: Clock, entry: BookOpen, completion: Check };
export const eventText = (e: DayEvent) => (e.kind === "session" ? `${e.title}, ${e.about ? "about " : ""}${formatMinutes(Number(e.detail))}` : e.kind === "completion" ? `Finished ${e.title}` : e.title);
export function DayEvents({ events }: { events: DayEvent[] }) {
  const days = [...new Set(events.map((e) => e.day))].sort();
  return <ol className="space-y-4">{days.map((d) => <li key={d} className="grid grid-cols-[3.5rem_1fr] gap-3"><span className="font-book text-lg font-semibold tabular-nums">{Number(d.slice(8))}<span className="hint ml-1 font-sans font-normal">{monthLabel(d, "ccc")}</span></span><ul className="space-y-1">{events.filter((e) => e.day === d).map((e, i) => { const I = ICON[e.kind]; return <li key={i}><Link href={e.href} className="flex items-start gap-2 hover:text-accent"><I size={16} aria-hidden className={e.kind === "completion" ? "mt-1 shrink-0 text-accent" : "mt-1 shrink-0 text-muted"} />{eventText(e)}</Link></li>; })}</ul></li>)}</ol>;
}
