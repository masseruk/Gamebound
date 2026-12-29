"use client";
import { useEffect, useState } from "react";
import { countTheme, editTheme, planTheme, removeTheme } from "@/app/actions/month";
import type { SelectionFilters } from "@/modules/challenge/types";
import type { Facets } from "@/modules/library/service";
import { plural } from "@/lib/format";
import { Confirm, Dialog } from "./dialog";
import { SelectionFilterFields } from "./selection-filters";
import { Button, Check, Field, LinkButton, Note, Section } from "./ui";
import { useAction } from "./use-action";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
type Theme = { id?: string; name: string; description: string | null; filters: SelectionFilters; repeatMonth: number | null; enabled: boolean; count?: number };

export function ThemeManager({ themes, upcoming, facets, empty, birthYear }: { themes: Theme[]; upcoming: { month: string; label: string; assigned: string | null; yearly: string | null }[]; facets: Facets; empty: SelectionFilters; birthYear: boolean }) {
  const [edit, setEdit] = useState<Theme | null>(null), plan = useAction(planTheme);
  return <div className="grid gap-x-16 gap-y-12 xl:grid-cols-[3fr_2fr]">
    <Section title="Your themes" action={<Button small onClick={() => setEdit({ name: "", description: null, filters: empty, repeatMonth: null, enabled: true })}>New theme</Button>}>
      <ul className="divide-y border-y">{themes.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4"><div className="min-w-0 flex-1 basis-60"><p className="font-semibold">{t.name}</p>{t.description && <p className="hint">{t.description}</p>}<p className="hint">{t.filters.birthYear && !birthYear ? "Add your birth year in Settings to use this" : plural(t.count ?? 0, "matching game")}{t.repeatMonth ? `. ${t.enabled ? "Every" : "Off, would be every"} ${MONTHS[t.repeatMonth - 1]}` : ""}</p></div><span className="flex gap-1"><Button small onClick={() => setEdit(t)}>Edit</Button><Confirm label="Delete" small tone="quiet" title={`Delete ${t.name}?`} body="Months that already used it keep their record of it." confirm="Delete" action={removeTheme} input={t.id!} /></span></li>)}</ul></Section>
    <Section title="The next twelve months">{plan.error && <Note tone="error" className="mb-3">{plan.error.text}</Note>}<ul className="divide-y border-y">{upcoming.map((m) => <li key={m.month}><label className="flex flex-wrap items-center justify-between gap-3 py-2"><span>{m.label}</span><select className="field max-w-60" value={m.assigned ?? ""} disabled={plan.pending} onChange={(e) => plan.run({ month: m.month, themeId: e.target.value || null })}><option value="">{m.yearly ? `${m.yearly} (every year)` : "No theme"}</option>{themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label></li>)}</ul></Section>
    <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit theme" : "New theme"} wide>{edit && <ThemeForm theme={edit} facets={facets} onDone={() => setEdit(null)} />}</Dialog>
  </div>;
}
function ThemeForm({ theme, facets, onDone }: { theme: Theme; facets: Facets; onDone: () => void }) {
  const [t, setT] = useState(theme), [n, setN] = useState<number | null>(theme.count ?? null), save = useAction(editTheme, { onDone });
  useEffect(() => { let live = true; const id = setTimeout(async () => { const r = await countTheme(t.filters).catch(() => null); if (live && r?.ok) setN(r.data); }, 250); return () => { live = false; clearTimeout(id); }; }, [t.filters]);
  return <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.run({ id: t.id, name: t.name, description: t.description, filters: t.filters, repeatMonth: t.repeatMonth, enabled: t.enabled }); }}>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Name"><input className="field" required maxLength={80} value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field><Field label="Description"><input className="field" value={t.description ?? ""} onChange={(e) => setT({ ...t, description: e.target.value })} /></Field></div>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Repeat every year in" hint="Replaces any other theme that repeats in that month."><select className="field" value={t.repeatMonth ?? ""} onChange={(e) => setT({ ...t, repeatMonth: e.target.value ? +e.target.value : null })}><option value="">Not every year</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field><Check label="Switched on" hint="When off, the yearly repeat is ignored." className="sm:mt-6" checked={t.enabled} onChange={(e) => setT({ ...t, enabled: e.target.checked })} /></div>
    <SelectionFilterFields theme value={t.filters} onChange={(filters) => setT({ ...t, filters })} facets={facets} />
    {save.error && <Note tone="error">{save.error.text}</Note>}
    <div className="sticky -bottom-5 -mx-5 flex flex-wrap items-center gap-3 border-t bg-surface px-5 py-4 sm:-bottom-6 sm:-mx-6 sm:px-6"><Button type="submit" tone="primary" disabled={save.pending}>Save theme</Button><span aria-live="polite" className="text-muted">{n === null ? "" : `${plural(n, "game")} could be drawn`}</span>{n === 0 && <LinkButton href="/library/review" small tone="quiet">Check the review queue</LinkButton>}</div>
  </form>;
}
