"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { connectProvider, disconnectProvider, listRommPlatforms, pauseProvider, setRommPlatforms, subscribePush, syncNow, testChannel, unsubscribePush } from "@/app/actions/settings";
import { ActionButton, Confirm } from "./dialog";
import { MultiPick } from "./pickers";
import { Button, Check, Field, Meter, Note, cx } from "./ui";
import { useAction } from "./use-action";

export type Account = { provider: string; enabled: boolean; status: string; config: Record<string, unknown>; hasSecrets: boolean; lastSync: string | null; lastError: string | null } | null;
const text = (d: FormData, k: string) => String(d.get(k) ?? "").trim();
const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
const Ext = ({ href, children }: { href: string; children: ReactNode }) => <a className="link" href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

function Status({ a, library }: { a: NonNullable<Account>; library?: boolean }) {
  const bad = a.status === "error" || a.status === "auth_error";
  return <Note tone={bad ? "error" : !a.enabled ? "warn" : "good"}>{bad ? a.lastError ?? "The last attempt failed." : !a.enabled ? "Paused. Nothing is synchronised until you resume." : library ? (a.lastSync ? `Connected. Last synchronised ${a.lastSync}.` : "Connected. The first synchronisation is under way or waiting.") : "Connected."}</Note>;
}
/** One provider's form. `values` turns the fields into what the server expects, and blank secrets keep the stored ones. */
function ProviderForm({ provider, account, values, children, library, submit = "Test and save", removal }: { provider: "steam" | "romm" | "igdb" | "ntfy" | "smtp"; account: Account; values: (d: FormData) => unknown; children: ReactNode; library?: boolean; submit?: string; removal: string }) {
  const [message, setMessage] = useState("");
  const a = useAction(connectProvider, { onDone: (m) => setMessage(String(m)) });
  const go = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setMessage(""); a.run({ provider, values: values(new FormData(e.currentTarget)) }); };
  return (
    <div className="space-y-5">
      {account && <Status a={account} library={library} />}
      <form onSubmit={go} className="max-w-xl space-y-4">{children}
        {a.error && <Note tone="error">{a.error.text}</Note>}{message && <Note tone="good">{message}</Note>}
        <Button type="submit" tone={account ? "plain" : "primary"} disabled={a.pending}>{a.pending ? "Testing the connection" : submit}</Button>
      </form>
      {account && <div className="flex flex-wrap gap-2 border-t pt-4">
        {library && <><ActionButton action={syncNow} input={provider as "steam"} small success="Started">Synchronise now</ActionButton><ActionButton action={pauseProvider} input={{ provider, enabled: !account.enabled }} small tone="quiet">{account.enabled ? "Pause" : "Resume"}</ActionButton></>}
        <Confirm label="Disconnect" small tone="quiet" title="Disconnect?" body={removal} confirm="Disconnect" action={disconnectProvider} input={provider} /></div>}
    </div>
  );
}
const secretHint = (a: Account) => (a?.hasSecrets ? "Stored. Leave empty to keep it." : undefined);

export function SteamForm({ account }: { account: Account }) {
  return <ProviderForm provider="steam" account={account} library removal="Gamebound forgets your key. Games, playtime and achievements already imported stay in your library." values={(d) => ({ config: { steamId: text(d, "steamId") }, secrets: { apiKey: text(d, "apiKey") } })}>
    <Field label="Steam profile" hint="Your profile address, custom name or 17-digit ID."><input name="steamId" className="field" defaultValue={str(account?.config.steamId)} required placeholder="https://steamcommunity.com/id/yourname" autoComplete="off" /></Field>
    <Field label="Web API key" hint={secretHint(account) ?? <>Create one at <Ext href="https://steamcommunity.com/dev/apikey">steamcommunity.com/dev/apikey</Ext>. It is stored encrypted and never sent to your browser.</>}><input name="apiKey" type="password" className="field" autoComplete="off" required={!account?.hasSecrets} /></Field>
  </ProviderForm>;
}
export const SteamAbout = () => <div className="space-y-2 text-muted"><p>Gamebound reads the games you own, your total and recent playtime, and your achievements. It cannot buy, install, change or message anything, and it never asks for your Steam password.</p><p>For this to work, <strong className="text-text">Game details</strong> must be public in your Steam privacy settings. Steam does not say when you played, only totals, so playtime is dated by when Gamebound noticed it change.</p></div>;

export function RommForm({ account }: { account: Account }) {
  const [how, setHow] = useState(account?.config.username ? "password" : "token");
  const keep = (k: string) => (Array.isArray(account?.config[k]) ? account!.config[k] : []);
  return <><ProviderForm provider="romm" account={account} library removal="Gamebound forgets the credentials. ROMs already imported stay in your library." values={(d) => ({ config: { url: text(d, "url"), username: how === "password" ? text(d, "username") : null, excludePlatforms: keep("excludePlatforms"), includePlatforms: keep("includePlatforms"), syncHours: Number(text(d, "syncHours")) || null }, secrets: how === "password" ? { password: text(d, "secret") } : { token: text(d, "secret") } })}>
    <Field label="Address" hint="If RomM runs on the same server, use the server's network address rather than localhost."><input name="url" type="url" className="field" defaultValue={str(account?.config.url)} required placeholder="http://192.168.1.10:8080" /></Field>
    <Field label="Sign in with"><select className="field" value={how} onChange={(e) => setHow(e.target.value)}><option value="token">A client API token</option><option value="password">User name and password</option></select></Field>
    {how === "password" && <Field label="User name"><input name="username" className="field" defaultValue={str(account?.config.username)} required autoComplete="off" /></Field>}
    <Field label={how === "password" ? "Password" : "Token"} hint={secretHint(account) ?? (how === "token" ? "Create it in RomM from your user menu, with read access to ROMs and platforms only." : "A RomM account with the Viewer role is enough.")}><input name="secret" type="password" className="field" autoComplete="off" required={!account?.hasSecrets} /></Field>
    <Field label="Check for changes every" className="max-w-56"><select name="syncHours" className="field" defaultValue={str(account?.config.syncHours)}><option value="">Same as other libraries</option>{[1, 6, 12, 24, 72, 168].map((h) => <option key={h} value={h}>{h < 24 ? `${h} h` : h === 24 ? "1 day" : `${h / 24} days`}</option>)}</select></Field>
  </ProviderForm>{account && <RommPlatforms excluded={keep("excludePlatforms") as string[]} />}</>;
}
function RommPlatforms({ excluded }: { excluded: string[] }) {
  const [names, setNames] = useState<string[] | null>(null), [skip, setSkip] = useState(excluded);
  const load = useAction(listRommPlatforms as (i: null) => ReturnType<typeof listRommPlatforms>, { onDone: setNames }), save = useAction(setRommPlatforms, { success: "Saved. Synchronising again." });
  if (!names) return <div className="mt-5"><Button small onClick={() => load.run(null)} disabled={load.pending}>{load.pending ? "Asking RomM" : "Choose platforms"}</Button>{load.error && <Note tone="error" className="mt-3">{load.error.text}</Note>}</div>;
  return <div className="mt-5 max-w-xl space-y-3"><MultiPick label="Leave these platforms out" empty="None" options={names.map((value) => ({ value }))} value={skip} onChange={setSkip} /><p className="hint">Games on a platform you leave out are marked as no longer owned, with all their history kept.</p><Button small onClick={() => save.run(skip)} disabled={save.pending}>Save platforms</Button>{save.error && <Note tone="error">{save.error.text}</Note>}{save.done && <Note tone="good">{save.done}</Note>}</div>;
}
export const RommAbout = () => <p className="text-muted">Gamebound reads the list of ROMs and platforms, with their artwork and details. It only ever reads: it never changes, moves, renames or deletes a ROM or anything else in RomM. RomM does not record reliable playtime, so its games arrive with their history unknown and wait for you to confirm.</p>;

export function IgdbForm({ account }: { account: Account }) {
  return <ProviderForm provider="igdb" account={account} removal="Details already fetched are kept. New games will have only what their store provides." values={(d) => ({ config: {}, secrets: { clientId: text(d, "clientId"), clientSecret: text(d, "clientSecret") } })}>
    <Field label="Client ID" hint={secretHint(account) ?? <>Register an application at <Ext href="https://dev.twitch.tv/console/apps">dev.twitch.tv/console/apps</Ext>. Use https://localhost as the redirect address and Confidential as the client type. Twitch requires two-factor authentication.</>}><input name="clientId" className="field" autoComplete="off" required={!account?.hasSecrets} /></Field>
    <Field label="Client secret" hint={secretHint(account)}><input name="clientSecret" type="password" className="field" autoComplete="off" required={!account?.hasSecrets} /></Field>
  </ProviderForm>;
}
export const IgdbAbout = () => <p className="text-muted">IGDB supplies genres, themes, release dates, studios, artwork and typical completion times, and helps recognise the same game across stores. Gamebound sends it game titles and store IDs only. It is free for personal use. Without it, Steam games still get their store description, and you can fill in anything by hand.</p>;

export function NtfyForm({ account }: { account: Account }) {
  return <><ProviderForm provider="ntfy" account={account} submit="Save" removal="No more notifications will be sent through ntfy." values={(d) => ({ config: { url: text(d, "url"), topic: text(d, "topic") }, secrets: { token: text(d, "token") } })}>
    <Field label="Server"><input name="url" type="url" className="field" defaultValue={str(account?.config.url) || "https://ntfy.sh"} required /></Field>
    <Field label="Topic" hint="On a public server anyone who knows the topic can read it, so choose something hard to guess."><input name="topic" className="field" defaultValue={str(account?.config.topic)} required autoComplete="off" /></Field>
    <Field label="Access token" hint={secretHint(account) ?? "Only if your topic needs one."}><input name="token" type="password" className="field" autoComplete="off" /></Field>
  </ProviderForm>{account && <div className="mt-4"><ActionButton action={testChannel} input="ntfy" small success="Sent">Send a test</ActionButton></div>}</>;
}
export function SmtpForm({ account }: { account: Account }) {
  const c = account?.config ?? {};
  return <><ProviderForm provider="smtp" account={account} submit="Save" removal="No more notifications will be sent by email." values={(d) => ({ config: { host: text(d, "host"), port: Number(text(d, "port")), secure: d.get("secure") === "on", user: text(d, "user") || null, from: text(d, "from"), to: text(d, "to") }, secrets: { password: text(d, "password") } })}>
    <div className="grid gap-4 sm:grid-cols-[1fr_7rem]"><Field label="Mail server"><input name="host" className="field" defaultValue={str(c.host)} required /></Field><Field label="Port"><input name="port" type="number" className="field" defaultValue={str(c.port) || 587} required /></Field></div>
    <Check name="secure" label="Encrypted from the start" hint="Usually port 465. Port 587 switches to encryption by itself." defaultChecked={c.secure === true} />
    <div className="grid gap-4 sm:grid-cols-2"><Field label="User name"><input name="user" className="field" defaultValue={str(c.user)} autoComplete="off" /></Field><Field label="Password" hint={secretHint(account)}><input name="password" type="password" className="field" autoComplete="new-password" /></Field>
      <Field label="From"><input name="from" type="email" className="field" defaultValue={str(c.from)} required /></Field><Field label="To"><input name="to" type="email" className="field" defaultValue={str(c.to)} required /></Field></div>
  </ProviderForm>{account && <div className="mt-4"><ActionButton action={testChannel} input="email" small success="Sent">Send a test</ActionButton></div>}</>;
}

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export function PushForm() {
  const [state, setState] = useState<"checking" | "insecure" | "unsupported" | "denied" | "off" | "on">("checking"), [problem, setProblem] = useState("");
  const add = useAction(subscribePush, { onDone: () => setState("on") }), remove = useAction(unsubscribePush, { onDone: () => setState("off") });
  useEffect(() => { (async () => {
    if (!window.isSecureContext) return setState("insecure");
    if (!("PushManager" in window) || !("serviceWorker" in navigator)) return setState("unsupported");
    if (Notification.permission === "denied") return setState("denied");
    const reg = await navigator.serviceWorker.getRegistration();
    setState((await reg?.pushManager.getSubscription()) ? "on" : "off");
  })().catch(() => setState("unsupported")); }, []);
  const enable = async () => {
    setProblem("");
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "denied" : "off");
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready, { key } = await (await fetch("/api/push-key")).json();
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
      add.run(sub.toJSON());
    } catch (e) { setProblem(`This browser would not subscribe: ${(e as Error).message}`); }
  };
  const disable = async () => { const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription(); if (sub) { await sub.unsubscribe(); remove.run(sub.endpoint); } };
  const error = problem || add.error?.text || remove.error?.text;
  return <div className="space-y-3">
    {state === "insecure" && <Note tone="warn">Push needs a secure address. Open Gamebound through HTTPS to turn it on. The deployment guide explains how.</Note>}
    {state === "unsupported" && <Note tone="warn">This browser does not support push. On an iPhone or iPad, add Gamebound to the Home Screen first and open it from there.</Note>}
    {state === "denied" && <Note tone="warn">Notifications are blocked for this site in your browser&apos;s settings.</Note>}
    {state === "off" && <Button onClick={enable} disabled={add.pending}>Turn on for this device</Button>}
    {state === "on" && <div className="flex flex-wrap items-center gap-2"><Note tone="good">On for this device.</Note><ActionButton action={testChannel} input="push" small success="Sent">Send a test</ActionButton><Button small tone="quiet" onClick={disable}>Turn off</Button></div>}
    {error && <Note tone="error">{error}</Note>}
  </div>;
}

type Preview = { format: string; count: number; skipped: number; complete: boolean; sample: string[]; extras: number };
/** Reads the file first and says what is in it. Nothing is added until the user agrees. */
export function FileImport({ store }: { store: "epic" | "gog" | "manual" }) {
  const [file, setFile] = useState<File | null>(null), [preview, setPreview] = useState<Preview | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [started, setStarted] = useState(false), [complete, setComplete] = useState(false);
  const router = useRouter();
  const send = async (f: File, confirm: boolean) => {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/import?store=${store}${confirm ? `&confirm=1${complete ? "&complete=1" : ""}` : ""}`, { method: "POST", body: f, headers: { "content-type": "application/octet-stream" } }), data = await r.json();
      if (!r.ok) throw new Error(data.error);
      if (confirm) { setStarted(true); setPreview(null); router.refresh(); } else setPreview(data);
    } catch (e) { setError((e as Error).message || "The file could not be sent."); setPreview(null); }
    setBusy(false);
  };
  return <div className="max-w-xl space-y-4">
    <Field label="File" hint="JSON or CSV, up to 40 MB."><input type="file" accept=".json,.csv,.txt,application/json,text/csv" className="field file:mr-3 file:rounded-sm file:border-0 file:bg-raised file:px-3 file:py-1.5 file:font-semibold file:text-text" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setStarted(false); setPreview(null); if (f) send(f, false); }} /></Field>
    {error && <Note tone="error">{error}</Note>}{started && <Note tone="good">Importing in the background. You can leave this page.</Note>}{busy && !preview && <p className="hint" role="status">Reading the file</p>}
    {preview && file && <div className="rounded-md bg-raised p-4"><p className="font-semibold">{preview.count.toLocaleString("en-GB")} games found <span className="font-normal text-muted">({preview.format})</span></p><p className="hint mt-1">{preview.sample.join(", ")}{preview.count > 5 ? " and more" : ""}</p>{preview.extras > 0 && <p className="hint mt-1">{preview.extras} of these look like DLC, demos or software and will be kept out of the monthly draw.</p>}{preview.skipped > 0 && <p className="hint mt-1">{preview.skipped} rows had no title and will be skipped.</p>}
      {preview.complete && <Check label="This is my whole library" hint="Games missing from the file will be marked as no longer owned." checked={complete} onChange={(e) => setComplete(e.target.checked)} />}
      <div className="mt-3 flex gap-2"><Button tone="primary" small disabled={busy} onClick={() => send(file, true)}>Import them</Button><Button tone="quiet" small onClick={() => setPreview(null)}>Cancel</Button></div></div>}
  </div>;
}
export const EpicAbout = () => <div className="space-y-2 text-muted"><p>Epic Games offers no way for other applications to read your library, and Gamebound will never ask for your Epic password. Instead, import a file from a program you already trust with your account:</p><ul className="list-disc space-y-1 pl-5"><li>Legendary: run <code className="rounded bg-raised px-1.5">legendary list --json &gt; epic.json</code> and choose that file.</li><li>Heroic Games Launcher: choose its saved library file. The user guide says where to find it.</li><li>A spreadsheet saved as CSV with a Title column.</li></ul><p>Playtime is not included, so these games wait for you to confirm whether you have played them.</p></div>;
export const GogAbout = () => <div className="space-y-2 text-muted"><p>GOG has no official interface for reading your library. The unofficial ones borrow the identity of GOG&apos;s own launcher, which Gamebound does not do, and it will never ask for your GOG password. Import a file instead:</p><ul className="list-disc space-y-1 pl-5"><li>Heroic Games Launcher: choose its saved GOG library file. The user guide says where to find it.</li><li>GOG Galaxy: use a library exporter that writes CSV with a Title column.</li><li>Any spreadsheet saved as CSV with a Title column.</li></ul></div>;

type Run = { id: string; provider: string; kind: string; status: string; processed: number; total: number | null; added: number; updated: number; removed: number; message: string | null; createdAt: string };
const NAMES: Record<string, string> = { steam: "Steam", romm: "RomM", epic: "Epic Games", gog: "GOG", manual: "File import" };
const WORK: Record<string, string> = { enrich_metadata: "Looking up details and artwork", find_duplicates: "Looking for duplicates", backup: "Backing up", scan_folder: "Checking a screenshot folder" };
/** Asks the server how imports are going: often while something is moving, rarely otherwise. */
export function SyncProgress({ showIdle }: { showIdle?: boolean }) {
  const [data, setData] = useState<{ runs: Run[]; busy: string[] } | null>(null), was = useRef(false), router = useRouter();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>, stop = false;
    const poll = async () => {
      try { const r = await fetch("/api/status"); if (r.ok) { const d = await r.json(); setData(d); const live = d.runs.some((x: Run) => x.status === "running" || x.status === "queued") || d.busy.length > 0; if (was.current && !live) router.refresh(); was.current = live; } } catch { /* the next poll may succeed */ }
      if (!stop) t = setTimeout(poll, was.current ? 2000 : 15_000);
    };
    poll();
    return () => { stop = true; clearTimeout(t); };
  }, [router]);
  if (!data) return null;
  const live = data.runs.filter((r) => ["running", "queued"].includes(r.status)), work = data.busy.filter((b) => WORK[b]);
  const recent = live.length ? live : showIdle ? data.runs.slice(0, 3) : [];
  if (!recent.length && !work.length) return showIdle ? <p className="text-muted">Nothing has been imported yet.</p> : null;
  return <ul className="space-y-4" aria-live="polite">
    {recent.map((r) => <li key={r.id}><div className="flex flex-wrap justify-between gap-x-4"><span className="font-semibold">{NAMES[r.provider] ?? r.provider}</span><span className={cx("hint tabular-nums", r.status === "failed" && "text-danger")}>{r.status === "queued" ? "Waiting to start" : r.status === "running" ? (r.total ? `${r.processed.toLocaleString("en-GB")} of ${r.total.toLocaleString("en-GB")}` : "Working") : r.status === "failed" ? "Failed" : `${r.added} added, ${r.updated} updated${r.removed ? `, ${r.removed} no longer owned` : ""}`}</span></div>
      {r.status === "running" && <Meter className="mt-2" value={r.total ? r.processed / r.total : 0} label={`${NAMES[r.provider] ?? r.provider} progress`} />}{r.message && <p className="hint mt-1">{r.message}</p>}</li>)}
    {work.map((w) => <li key={w} className="text-muted">{WORK[w]}</li>)}
  </ul>;
}
