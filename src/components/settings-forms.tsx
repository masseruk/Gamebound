"use client";
import { useState, type ReactNode } from "react";
import { saveSettings } from "@/app/actions/settings";
import { NOTIFICATION_TYPES } from "@/lib/labels";
import type { Channel, NotificationType, Settings } from "@/modules/settings/schema";
import { Button, Check, Field, Note } from "./ui";
import { useAction } from "./use-action";

/** Edits one or more whole sections of the settings and saves them together. */
function useSettings<K extends keyof Settings>(initial: Pick<Settings, K>, onSaved?: () => void) {
  const [v, setV] = useState(initial);
  const a = useAction(saveSettings, { success: "Saved.", onDone: onSaved });
  const set = <S extends K>(section: S, patch: Partial<Settings[S]>) => { a.clear(); setV((o) => ({ ...o, [section]: { ...o[section], ...patch } })); };
  const foot = (label = "Save", extra?: ReactNode) => <div className="flex flex-wrap items-center gap-3 pt-2"><Button type="submit" tone="primary" disabled={a.pending}>{a.pending ? "Saving" : label}</Button>{extra}{a.error && <Note tone="error">{a.error.text}</Note>}{a.done && <Note tone="good">{a.done}</Note>}</div>;
  return { v, set, foot, submit: (e: React.FormEvent) => { e.preventDefault(); a.run(v); } };
}
const Num = ({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number | null; min: number; max: number; onChange: (n: number | null) => void }) => <Field label={label} hint={hint}><input type="number" inputMode="numeric" className="field max-w-32" min={min} max={max} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Math.round(Number(e.target.value)))} /></Field>;
const Hour = ({ label, value, onChange, hint }: { label: string; hint?: string; value: number; onChange: (n: number) => void }) => <Field label={label} hint={hint}><select className="field max-w-40" value={value} onChange={(e) => onChange(+e.target.value)}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}</select></Field>;
const Group = ({ title, children }: { title: string; children: ReactNode }) => <fieldset className="border-t pt-6 first:border-0 first:pt-0"><legend className="heading float-left mb-4 w-full">{title}</legend><div className="clear-both space-y-5">{children}</div></fieldset>;

export function SelectionSettings({ settings, onSaved, label, short }: { settings: Pick<Settings, "selection" | "economy" | "reroll">; onSaved?: () => void; label?: string; short?: boolean }) {
  const { v, set, foot, submit } = useSettings(settings, onSaved);
  return <form onSubmit={submit} className="max-w-2xl space-y-8">
    <Group title="What can be drawn">
      <Check label="Include games whose play history is not known" hint="Off by default. Otherwise a game you finished years ago on another platform could be drawn. Confirming games in the review queue is safer." checked={v.selection.includeUnknownHistory} onChange={(e) => set("selection", { includeUnknownHistory: e.target.checked })} />
      <Check label="When filtering by length, keep games whose length is not known" checked={v.selection.includeUnknownLength} onChange={(e) => set("selection", { includeUnknownLength: e.target.checked })} />
      <Num label="Games on each shortlist" value={v.selection.shortlistSize} min={2} max={10} onChange={(n) => set("selection", { shortlistSize: n ?? 5 })} />
      <Num label="The year you were born" hint="Optional. Used only by the theme for games released that year." value={v.selection.birthYear} min={1900} max={2100} onChange={(birthYear) => set("selection", { birthYear })} />
    </Group>
    {!short && <><Group title="Free reroll">
      <p className="hint">One a month. After you choose a game it stays available until either of these is reached.</p>
      <Num label="Hours after choosing" value={v.reroll.windowHours} min={1} max={744} onChange={(n) => set("reroll", { windowHours: n ?? 24 })} />
      <Num label="Minutes played" value={v.reroll.maxMinutes} min={1} max={6000} onChange={(n) => set("reroll", { maxMinutes: n ?? 30 })} />
    </Group>
    <Group title="Coins">
      <p className="hint">Changes apply from now on. Your balance and its history stay as they are.</p>
      <div className="grid gap-5 sm:grid-cols-3"><Num label="Earned by finishing" value={v.economy.completionReward} min={0} max={100} onChange={(n) => set("economy", { completionReward: n ?? 0 })} />
        <Num label="Cost of a replacement" value={v.economy.abandonCost} min={0} max={100} onChange={(n) => set("economy", { abandonCost: n ?? 0 })} />
        <Num label="Most you can hold" value={v.economy.maxBalance} min={1} max={100} onChange={(n) => set("economy", { maxBalance: n ?? 1 })} /></div>
    </Group></>}
    {foot(label)}
  </form>;
}

const SWATCHES = [["Verdigris", "#7fbfae"], ["Ochre", "#d9a856"], ["Brick", "#d98268"], ["Heather", "#b497cf"], ["Slate blue", "#86a8d6"], ["Moss", "#a3b86c"], ["Rose", "#d98ba3"], ["Bone", "#d6cfbf"]];
export function AppearanceSettings({ settings }: { settings: Pick<Settings, "appearance"> }) {
  const { v, set, foot, submit } = useSettings(settings), a = v.appearance;
  return <form onSubmit={submit} className="max-w-2xl space-y-6">
    <Check label="Take the accent colour from the Game of the Month" hint="Colours are adjusted where needed so that text stays readable." checked={a.dynamicAccent} onChange={(e) => set("appearance", { dynamicAccent: e.target.checked })} />
    <fieldset><legend className="mb-2 text-sm font-semibold">{a.dynamicAccent ? "Accent when there is no game" : "Accent colour"}</legend><div className="flex flex-wrap gap-2">{SWATCHES.map(([n, c]) => <label key={c} className="flex min-h-11 items-center gap-2 rounded-md border border-line px-3 has-checked:border-accent"><input type="radio" name="accent" className="sr-only" checked={a.accent.toLowerCase() === c} onChange={() => set("appearance", { accent: c })} /><span className="size-5 rounded-full" style={{ background: c }} />{n}</label>)}
      <label className="flex min-h-11 items-center gap-2 rounded-md border border-line px-3"><input type="color" className="size-7 bg-transparent" value={a.accent} onChange={(e) => set("appearance", { accent: e.target.value })} />Other</label></div></fieldset>
    <Check label="Reveal the shortlist one game at a time" hint="You can always skip it, and it never plays if your device asks for reduced motion." checked={a.reveal} onChange={(e) => set("appearance", { reveal: e.target.checked })} />
    <div className="grid max-w-md gap-5 sm:grid-cols-2"><Field label="Library opens as"><select className="field" value={a.libraryView} onChange={(e) => set("appearance", { libraryView: e.target.value as "grid" })}><option value="grid">Covers</option><option value="list">List</option></select></Field>
      <Field label="Cover size"><select className="field" value={a.coverSize} onChange={(e) => set("appearance", { coverSize: e.target.value as "m" })}><option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option></select></Field></div>
    {foot()}
  </form>;
}
export function SyncSettings({ settings }: { settings: Pick<Settings, "sync"> }) {
  const { v, set, foot, submit } = useSettings(settings);
  return <form onSubmit={submit} className="max-w-2xl space-y-5"><div className="grid gap-5 sm:grid-cols-2">
    <Field label="Check for new games every"><select className="field" value={v.sync.ownershipHours} onChange={(e) => set("sync", { ownershipHours: +e.target.value })}>{[6, 12, 24, 48, 168].map((h) => <option key={h} value={h}>{h < 24 ? `${h} hours` : h === 24 ? "day" : `${h / 24} days`}</option>)}</select></Field>
    <Field label="Check playtime and achievements every"><select className="field" value={v.sync.progressMinutes} onChange={(e) => set("sync", { progressMinutes: +e.target.value })}>{[15, 30, 60, 180, 360, 720, 1440].map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : m === 60 ? "hour" : m === 1440 ? "day" : `${m / 60} hours`}</option>)}</select></Field></div>{foot()}</form>;
}
const CHANNELS: [Channel, string][] = [["app", "In Gamebound"], ["push", "Push"], ["ntfy", "ntfy"], ["email", "Email"]];
export function NotificationSettings({ settings }: { settings: Pick<Settings, "notifications"> }) {
  const { v, set, foot, submit } = useSettings(settings), n = v.notifications;
  const flip = (t: NotificationType, c: Channel) => set("notifications", { types: { ...n.types, [t]: { ...n.types[t], [c]: !n.types[t][c] } } });
  return <form onSubmit={submit} className="space-y-6">
    <div className="grid max-w-2xl gap-5 sm:grid-cols-2"><Hour label="Send daily notifications at" value={n.hour} onChange={(hour) => set("notifications", { hour })} /><Num label="Days before the month ends" hint="When to mention the deadline." value={n.deadlineDays} min={1} max={14} onChange={(d) => set("notifications", { deadlineDays: d ?? 5 })} /></div>
    <ul className="divide-y border-y">{(Object.keys(NOTIFICATION_TYPES) as NotificationType[]).map((t) => <li key={t} className="flex flex-wrap items-center justify-between gap-x-6 py-2"><span className="min-w-56 flex-1">{NOTIFICATION_TYPES[t]}</span>
      <span className="flex flex-wrap gap-x-5">{CHANNELS.map(([c, l]) => <label key={c} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="check" checked={n.types[t][c]} onChange={() => flip(t, c)} aria-label={`${NOTIFICATION_TYPES[t]}: ${l}`} />{l}</label>)}</span></li>)}</ul>
    {foot()}
  </form>;
}
export function BackupSettings({ settings }: { settings: Pick<Settings, "backup"> }) {
  const { v, set, foot, submit } = useSettings(settings), b = v.backup;
  return <form onSubmit={submit} className="max-w-2xl space-y-5">
    <Check label="Back up automatically" checked={b.enabled} onChange={(e) => set("backup", { enabled: e.target.checked })} />
    <div className="grid gap-5 sm:grid-cols-3"><Num label="Every (days)" value={b.everyDays} min={1} max={30} onChange={(n) => set("backup", { everyDays: n ?? 1 })} /><Hour label="At" value={b.hour} onChange={(hour) => set("backup", { hour })} /><Num label="Backups to keep" value={b.keep} min={1} max={365} onChange={(n) => set("backup", { keep: n ?? 14 })} /></div>
    <Check label="Include screenshots and artwork" hint="Pictures already in an earlier backup are not copied again." checked={b.includeMedia} onChange={(e) => set("backup", { includeMedia: e.target.checked })} />
    {foot()}
  </form>;
}
