import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { EpicAbout, FileImport, GogAbout, IgdbAbout, IgdbForm, NtfyForm, PushForm, RommAbout, RommForm, SmtpForm, SteamAbout, SteamForm, SyncProgress } from "@/components/connections";
import { AppearanceSettings, BackupSettings, NotificationSettings, SelectionSettings, SyncSettings } from "@/components/settings-forms";
import { AddFolder, BackupNow, CheckBackup, FolderButtons, Pairing, PasswordForm, ProfileForm, SignOut, SignOutOthers, Unpair } from "@/components/settings-panels";
import { LinkButton, Note, PageHeader, Section, cx } from "@/components/ui";
import { accountsFor } from "@/lib/accounts";
import { now } from "@/lib/clock";
import { env } from "@/lib/env";
import { formatBytes, plural } from "@/lib/format";
import { STOREFRONT_LABEL } from "@/lib/labels";
import { requireUser, type SessionUser } from "@/lib/session";
import { SECTIONS, type SectionKey } from "@/lib/settings-sections";
import { formatDate } from "@/lib/time";
import { listSessions, SESSION_COOKIE } from "@/modules/auth/service";
import { listBackups, recentRuns } from "@/modules/backup/service";
import { listRuns } from "@/modules/integrations/service";
import { libraryStats } from "@/modules/stats/service";
import { listDevices } from "@/modules/screenshots/devices";
import { listFolders } from "@/modules/screenshots/folders";
import { storageStatus } from "@/modules/settings/storage";
import { sha256 } from "@/lib/crypto";

type Params = { params: Promise<{ section: string }> };
const known = (s: string): s is SectionKey => Object.hasOwn(SECTIONS, s);
export async function generateMetadata({ params }: Params): Promise<Metadata> { const { section } = await params; return { title: known(section) ? SECTIONS[section][0] : "Settings" }; }
export default async function SettingsSection({ params }: Params) {
  const { section } = await params, user = await requireUser();
  if (!known(section)) notFound();
  return <><PageHeader title={SECTIONS[section][0]}><LinkButton href="/settings" tone="quiet" className="lg:hidden">All settings</LinkButton></PageHeader>
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-14"><nav aria-label="Settings" className="hidden lg:block"><ul className="sticky top-8 space-y-0.5">{Object.entries(SECTIONS).map(([k, [t]]) => <li key={k}><Link href={`/settings/${k}`} aria-current={k === section ? "page" : undefined} className={cx("flex min-h-10 items-center rounded-md px-3", k === section ? "bg-raised font-semibold text-accent" : "text-muted hover:text-text")}>{t}</Link></li>)}</ul></nav>
      <div className="min-w-0">{await PANELS[section](user)}</div></div></>;
}
const Block = ({ title, children, id }: { title: string; children: ReactNode; id?: string }) => <Section title={title} id={id}><div className="max-w-3xl">{children}</div></Section>;
const Fold = ({ title, state, children, open }: { title: string; state?: string; children: ReactNode; open?: boolean }) => <details open={open} className="border-t py-2 last:border-b"><summary className="flex min-h-12 cursor-pointer items-center justify-between gap-4"><span className="text-lg font-semibold">{title}</span>{state && <span className="hint">{state}</span>}</summary><div className="space-y-6 pt-2 pb-8">{children}</div></details>;
const PROVIDER: Record<string, string> = { ...STOREFRONT_LABEL, manual: "Spreadsheet", igdb: "Game details" };
const OUTCOME = { queued: "Waiting", running: "Running", succeeded: "Finished", partial: "Finished with problems", failed: "Failed" };

const PANELS: Record<SectionKey, (user: SessionUser) => Promise<ReactNode>> = {
  async integrations(user) {
    const [a, runs, lib] = await Promise.all([accountsFor(user.id, user.tz), listRuns(user.id, 12), libraryStats(user.id)]), n = (s: string) => lib.stores.find((x) => x.label === s)?.value ?? 0, count = (s: string) => (n(s) ? plural(n(s), "game") : undefined);
    const state = (p: string) => (!a[p] ? "Not connected" : a[p].status === "error" || a[p].status === "auth_error" ? "Needs attention" : !a[p].enabled ? "Paused" : count(p) ?? "Connected"), attention = (p: string) => !!a[p] && (a[p].status === "error" || a[p].status === "auth_error");
    return <><div className="mb-8 max-w-xl"><SyncProgress /></div>
      <div className="max-w-3xl"><Fold title="Steam" state={state("steam")} open={attention("steam")}><SteamAbout /><SteamForm account={a.steam ?? null} /></Fold><Fold title="RomM" state={state("romm")} open={attention("romm")}><RommAbout /><RommForm account={a.romm ?? null} /></Fold>
        <Fold title="Epic Games" state={count("epic") ?? "By file"}><EpicAbout /><FileImport store="epic" /></Fold><Fold title="GOG" state={count("gog") ?? "By file"}><GogAbout /><FileImport store="gog" /></Fold>
        <Fold title="A spreadsheet or list" state={count("manual")}><p className="text-muted">Any CSV with a Title column, for games on consoles, on discs or anywhere else. Platform, Playtime and Status columns are used when they are there. You can also <Link className="link" href="/library/add">add one game by hand</Link>.</p><FileImport store="manual" /></Fold>
        <Fold title="Game details from IGDB" state={state("igdb")} open={attention("igdb")}><IgdbAbout /><IgdbForm account={a.igdb ?? null} /></Fold></div>
      <Block title="How often to check"><SyncSettings settings={{ sync: user.settings.sync }} /></Block>
      {runs.length > 0 && <Block title="Recent activity"><ul className="divide-y border-y">{runs.map((r) => <li key={r.id} className="py-3"><div className="flex flex-wrap justify-between gap-x-6"><span className="font-semibold">{PROVIDER[r.provider] ?? r.provider}, {r.kind === "progress" ? "playtime and achievements" : r.trigger === "import" ? "file import" : "library"}</span><span className="hint">{formatDate(r.createdAt, user.tz, "d LLL, HH:mm")}</span></div><p className={cx("text-sm", r.status === "failed" ? "text-danger" : "text-muted")}>{OUTCOME[r.status]}{r.status === "succeeded" || r.status === "partial" ? `: ${[r.added && `${r.added} added`, r.updated && `${r.updated} updated`, r.removed && `${r.removed} no longer owned`].filter(Boolean).join(", ") || "nothing new"}` : ""}{r.message ? `. ${r.message}` : ""}</p></li>)}</ul></Block>}</>;
  },
  challenge: async (user) => <><SelectionSettings settings={{ selection: user.settings.selection, economy: user.settings.economy, reroll: user.settings.reroll }} /><p className="mt-10"><LinkButton href="/month/themes">Edit themes</LinkButton></p></>,
  appearance: async (user) => <AppearanceSettings settings={{ appearance: user.settings.appearance }} />,
  async screenshots(user) {
    const [devices, folders] = await Promise.all([listDevices(user.id), listFolders(user.id)]);
    return <><Block title="Windows companion"><div className="space-y-5"><p className="text-muted">A small tray program that watches the screenshot folders you choose, and nothing else, and sends new pictures here. It never changes the originals. The companion guide explains how to install it.</p>
        {devices.length > 0 && <ul className="divide-y border-y">{devices.map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span><span className="font-semibold">{d.name}</span><span className="hint block">{d.lastSeenAt ? `Last seen ${formatDate(d.lastSeenAt, user.tz, "d LLL, HH:mm")}` : "Not seen yet"}</span></span><Unpair id={d.id} name={d.name} /></li>)}</ul>}<Pairing /></div></Block>
      <Block title="Watched folders"><div className="space-y-5"><p className="text-muted">For screenshots already on the server, such as those from an emulator or a synced handheld. Gamebound only reads them and keeps its own copy.</p>
        {folders.length > 0 && <ul className="divide-y border-y">{folders.map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0"><code className="break-all">{f.path}</code><span className={cx("block text-sm", f.lastError ? "text-danger" : "text-muted")}>{f.lastError ?? (!f.enabled ? "Paused" : f.lastScanAt ? `Checked ${formatDate(f.lastScanAt, user.tz, "d LLL, HH:mm")}` : "Waiting for the first check")}</span></span><FolderButtons id={f.id} enabled={f.enabled} /></li>)}</ul>}<AddFolder root={env.watchRoot} /></div></Block></>;
  },
  async notifications(user) {
    const a = await accountsFor(user.id, user.tz);
    return <><NotificationSettings settings={{ notifications: user.settings.notifications }} /><Block title="Push on this device"><PushForm /></Block><Block title="ntfy"><NtfyForm account={a.ntfy ?? null} /></Block><Block title="Email"><SmtpForm account={a.smtp ?? null} /></Block></>;
  },
  async backup(user) {
    const [names, runs, places] = await Promise.all([listBackups(), recentRuns(), storageStatus()]), running = runs.some((r) => r.status === "running" && now().getTime() - r.startedAt.getTime() < 6 * 3_600_000), last = runs.find((r) => r.status !== "running");
    return <><Block title="Backups"><div className="space-y-5"><p className="text-muted">Each backup holds the database and, if you choose, every original picture. It is checked after it is written. The key that protects your saved passwords is left out on purpose: keep a copy of the configuration folder somewhere else. Restoring is done on the server with one command, described in the backup guide.</p>
        {last?.status === "failed" && <Note tone="error">The last backup failed: {last.error}</Note>}{running ? <Note>A backup is running.</Note> : <BackupNow />}
        {names.length > 0 ? <ul className="divide-y border-y">{names.map((n) => { const r = runs.find((x) => x.name === n); return <li key={n} className="flex flex-wrap items-center justify-between gap-3 py-3"><span><code className="text-sm">{n}</code><span className="hint block">{r ? [formatDate(r.startedAt, user.tz, "d LLLL yyyy, HH:mm"), r.bytes !== null && formatBytes(r.bytes), r.verifiedAt && "checked"].filter(Boolean).join(", ") : "Found in the backup folder"}</span></span><CheckBackup name={n} /></li>; })}</ul> : <p className="text-muted">There are no backups yet.</p>}</div></Block>
      <Block title="Automatic backups"><BackupSettings settings={{ backup: user.settings.backup }} /></Block>
      <Block title="Take your data with you"><p className="mb-4 text-muted">Everything you have recorded, as one readable JSON file. Pictures are listed but not included; the originals are ordinary files in the media folder.</p><a className="btn btn-plain" href="/api/export" download>Download my data</a></Block>
      <Block title="Storage"><ul className="divide-y border-y">{places.map((p) => <li key={p.variable} className="flex flex-wrap justify-between gap-x-6 py-3"><span className="min-w-0"><span className="font-semibold">{p.name}</span><code className="block text-sm break-all text-muted">{p.path}</code></span><span className={cx("text-sm", p.ok || p.variable === "WATCH_ROOT" ? "text-muted" : "text-danger")}>{p.ok ? `${formatBytes(p.free)} free` : p.variable === "WATCH_ROOT" ? "Not set up" : "Cannot be written to"}</span></li>)}</ul></Block></>;
  },
  async profile(user) {
    const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "", sessions = (await listSessions(user.id)).filter((s) => s.expiresAt > new Date()).sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime()), zones = Intl.supportedValuesOf("timeZone");
    const device = (ua: string | null) => (!ua ? "Unknown device" : `${/Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "A browser"} on ${/Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "a Mac" : /Linux/.test(ua) ? "Linux" : "something else"}`);
    return <><Block title="Profile"><p className="mb-5 text-muted">Signed in as {user.username}.</p><ProfileForm displayName={user.displayName} timezone={user.tz} zones={zones.includes("UTC") ? zones : ["UTC", ...zones]} /></Block><Block title="Password"><PasswordForm /></Block>
      <Block title="Signed-in devices"><ul className="mb-5 divide-y border-y">{sessions.map((s) => <li key={s.tokenHash} className="flex justify-between gap-4 py-3"><span>{device(s.userAgent)}</span><span className="hint">{s.tokenHash === sha256(token) ? "This device" : `Last used ${formatDate(s.lastSeenAt, user.tz, "d LLL, HH:mm")}`}</span></li>)}</ul><div className="flex flex-wrap gap-2"><SignOut />{sessions.length > 1 && <SignOutOthers />}</div></Block></>;
  },
};
