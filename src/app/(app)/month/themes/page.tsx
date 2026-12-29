import type { Metadata } from "next";
import { ThemeManager } from "@/components/themes";
import { PageHeader } from "@/components/ui";
import { now } from "@/lib/clock";
import { requireUser } from "@/lib/session";
import { addMonths, monthKey, monthLabel } from "@/lib/time";
import { eligibleCount } from "@/modules/challenge/eligibility";
import { listAssignments, listThemes } from "@/modules/challenge/themes";
import { emptyFilters } from "@/modules/challenge/types";
import { facets } from "@/modules/library/service";

export const metadata: Metadata = { title: "Monthly themes" };
export default async function Themes() {
  const user = await requireUser(), current = monthKey(now(), user.tz);
  const [themes, assigned, choices] = await Promise.all([listThemes(user.id), listAssignments(user.id), facets(user.id)]);
  const counts = await Promise.all(themes.map((t) => eligibleCount({ userId: user.id, settings: user.settings, filters: [{ ...emptyFilters(), ...t.filters }] })));
  const upcoming = Array.from({ length: 12 }, (_, i) => addMonths(current, i)).map((m) => {
    const exact = assigned.find((a) => a.month === m), yearly = themes.find((t) => t.enabled && t.repeatMonth === Number(m.slice(5, 7)));
    return { month: m, label: monthLabel(m), assigned: exact?.themeId ?? null, yearly: yearly?.name ?? null };
  });
  return <><PageHeader title="Monthly themes" intro="A theme narrows the draw for a month. It adds to the usual rules and never brings back a game you have already played. You can always skip it for a month." />
    <ThemeManager themes={themes.map((t, i) => ({ id: t.id, name: t.name, description: t.description, filters: { ...emptyFilters(), ...t.filters }, repeatMonth: t.repeatMonth, enabled: t.enabled, count: counts[i] }))} upcoming={upcoming} facets={choices} empty={emptyFilters()} birthYear={user.settings.selection.birthYear !== null} /></>;
}
