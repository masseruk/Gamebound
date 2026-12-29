import type { Spine } from "@/components/spines";
import { headline, outcomeOf } from "@/modules/calendar/service";
import type { MonthRow } from "@/modules/stats/service";

export function spinesFor(year: number, months: MonthRow[], current: string): Spine[] {
  const first = months[0]?.month ?? current;
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}-01`, row = months.find((m) => m.month === month), a = headline(row);
    // Months before Gamebound was installed were not skipped, they simply were not tracked.
    return { month, outcome: month < first ? "future" as const : outcomeOf(row, month, current), title: a?.title ?? null, accent: a?.accent ?? null, untracked: month < first };
  });
}
