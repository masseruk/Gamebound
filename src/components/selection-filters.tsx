"use client";
import type { SelectionFilters } from "@/modules/challenge/types";
import { LENGTH_PRESETS, STOREFRONT_LABEL } from "@/lib/labels";
import type { Facets } from "@/modules/library/service";
import { MultiPick } from "./pickers";
import { Check, Field, cx } from "./ui";

/** Shared by the draw and by monthly themes, so a theme can use every filter the draw has. */
export function SelectionFilterFields({ value: f, onChange, facets, theme }: { value: SelectionFilters; onChange: (f: SelectionFilters) => void; facets: Facets; theme?: boolean }) {
  const set = (p: Partial<SelectionFilters>) => onChange({ ...f, ...p });
  const lengthOn = f.lengthMin !== null || f.lengthMax !== null;
  const preset = LENGTH_PRESETS.find((p) => p.min === f.lengthMin && p.max === f.lengthMax);
  const num = (v: string, by = 1) => (v === "" ? null : Math.max(0, Math.round(Number(v) * by)));
  const named = (l: { id: string; name: string }[]) => l.map((c) => ({ value: c.id, label: c.name }));
  const decade = f.yearFrom !== null && f.yearTo === f.yearFrom + 9 && f.yearFrom % 10 === 0 ? String(f.yearFrom) : "";
  return (
    <div className="space-y-7">
      <fieldset><legend className="mb-2 font-semibold">How long to finish</legend>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!lengthOn} onClick={() => set({ lengthMin: null, lengthMax: null })} className={cx("btn btn-sm min-h-11", !lengthOn ? "btn-primary" : "btn-plain")}>Any length</button>
          {LENGTH_PRESETS.map((p) => <button key={p.label} type="button" aria-pressed={preset === p} onClick={() => set({ lengthMin: p.min, lengthMax: p.max })} className={cx("btn btn-sm min-h-11", preset === p ? "btn-primary" : "btn-plain")}>{p.label}</button>)}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="From (hours)" className="w-32"><input type="number" min={0} step={0.5} className="field" value={f.lengthMin === null ? "" : f.lengthMin / 60} onChange={(e) => set({ lengthMin: num(e.target.value, 60) })} /></Field>
          <Field label="To (hours)" className="w-32"><input type="number" min={0} step={0.5} className="field" value={f.lengthMax === null ? "" : f.lengthMax / 60} onChange={(e) => set({ lengthMax: num(e.target.value, 60) })} /></Field>
        </div>
        {lengthOn && <Check label="Include games whose length is not known" checked={f.includeUnknownLength} onChange={(e) => set({ includeUnknownLength: e.target.checked })} />}
      </fieldset>
      <div className="grid gap-3 md:grid-cols-2">
        <MultiPick label="Platform" options={facets.platforms} value={f.platforms} onChange={(platforms) => set({ platforms })} />
        <MultiPick label="Storefront" options={facets.stores.map((s) => ({ ...s, label: STOREFRONT_LABEL[s.value] }))} value={f.storefronts} onChange={(v) => set({ storefronts: v as SelectionFilters["storefronts"] })} />
        <MultiPick label="Genre" options={facets.genres} value={f.genres} onChange={(genres) => set({ genres })} />
        <MultiPick label="Never these genres" empty="None" options={facets.genres} value={f.excludedGenres} onChange={(excludedGenres) => set({ excludedGenres })} />
        <MultiPick label="Setting and mood" options={facets.themes} value={f.themes} onChange={(themes) => set({ themes })} />
        <MultiPick label="Developer" options={facets.developers} value={f.developers} onChange={(developers) => set({ developers })} />
        <MultiPick label="Series" options={facets.franchises} value={f.franchises} onChange={(franchises) => set({ franchises })} />
        <MultiPick label="Country of the studio" options={facets.countries} value={f.countries} onChange={(countries) => set({ countries })} />
        <MultiPick label="Collections" options={named(facets.collections)} value={f.collections} onChange={(collections) => set({ collections })} />
        <MultiPick label="Never these collections" empty="None" options={named(facets.collections)} value={f.excludedCollections} onChange={(excludedCollections) => set({ excludedCollections })} />
        <MultiPick label="Tags" options={named(facets.tags)} value={f.tags} onChange={(tags) => set({ tags })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Decade"><select className="field" value={decade} onChange={(e) => set(e.target.value ? { yearFrom: +e.target.value, yearTo: +e.target.value + 9 } : { yearFrom: null, yearTo: null })}><option value="">{decade || (f.yearFrom === null && f.yearTo === null) ? "Any" : "Custom range"}</option>{facets.decades.map((d) => <option key={d.value} value={d.value}>{d.value}s</option>)}</select></Field>
        <Field label="Released from"><input type="number" min={1950} max={2100} className="field" value={f.yearFrom ?? ""} onChange={(e) => set({ yearFrom: num(e.target.value) })} /></Field>
        <Field label="Released until"><input type="number" min={1950} max={2100} className="field" value={f.yearTo ?? ""} onChange={(e) => set({ yearTo: num(e.target.value) })} /></Field>
        <Field label="Game mode"><select className="field" value={f.mode} onChange={(e) => set({ mode: e.target.value as SelectionFilters["mode"] })}><option value="any">Any with single-player</option><option value="single_only">Single-player only</option><option value="with_multiplayer">Also has multiplayer</option></select></Field>
      </div>
      {theme && <Check label="Only games from the year I was born" hint="Uses the birth year in Settings, under Monthly challenge." checked={f.birthYear} onChange={(e) => set({ birthYear: e.target.checked })} />}
    </div>
  );
}
