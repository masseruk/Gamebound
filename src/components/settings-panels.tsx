"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { logout, signOutOthers, updatePassword, updateProfile } from "@/app/actions/auth";
import { backupNow, checkBackup, pairDevice, pauseFolder, unpairDevice, unwatchFolder, watchFolder } from "@/app/actions/settings";
import { ActionButton, Confirm } from "./dialog";
import { Button, Field, Note } from "./ui";
import { useAction } from "./use-action";

export function ProfileForm({ displayName, timezone, zones }: { displayName: string; timezone: string; zones: string[] }) {
  const a = useAction(updateProfile, { success: "Saved." });
  return <form className="max-w-xl space-y-5" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); a.run({ displayName: String(d.get("displayName")), timezone: String(d.get("timezone")) }); }}>
    <Field label="Display name"><input name="displayName" className="field" required maxLength={60} defaultValue={displayName} /></Field>
    <Field label="Timezone" hint="Decides when a month begins and which day things belong to. Months that have ended keep their results."><select name="timezone" className="field" defaultValue={timezone}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</select></Field>
    {a.error && <Note tone="error">{a.error.text}</Note>}{a.done && <Note tone="good">{a.done}</Note>}<Button type="submit" tone="primary" disabled={a.pending}>Save</Button></form>;
}
export function PasswordForm() {
  const [mismatch, setMismatch] = useState(false), a = useAction(updatePassword, { success: "Password changed. Other devices have been signed out." });
  return <form className="max-w-xl space-y-5" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget, d = new FormData(f), v = (k: string) => String(d.get(k)); setMismatch(v("next") !== v("again")); if (v("next") === v("again")) { a.run({ current: v("current"), next: v("next") }); f.reset(); } }}>
    <Field label="Current password"><input name="current" type="password" className="field" required autoComplete="current-password" /></Field>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="New password" hint="At least 10 characters."><input name="next" type="password" className="field" required minLength={10} autoComplete="new-password" /></Field><Field label="New password again"><input name="again" type="password" className="field" required autoComplete="new-password" /></Field></div>
    {mismatch && <Note tone="error">The two new passwords are different.</Note>}{a.error && <Note tone="error">{a.error.text}</Note>}{a.done && <Note tone="good">{a.done}</Note>}<Button type="submit" tone="primary" disabled={a.pending}>Change password</Button></form>;
}
export const SignOut = () => <form action={logout}><Button type="submit">Sign out</Button></form>;
export const SignOutOthers = () => <Confirm label="Sign out everywhere else" title="Sign out all other devices?" body="This device stays signed in. Paired companions are not affected." confirm="Sign them out" action={signOutOthers} input={undefined} />;

export function Pairing() {
  const router = useRouter(), [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null), a = useAction(pairDevice, { onDone: (d) => setCode(JSON.parse(JSON.stringify(d))) });
  // The new device appears in the list once it has used the code.
  useEffect(() => { if (!code) return; const t = setInterval(() => { if (Date.parse(code.expiresAt) < Date.now()) setCode(null); else router.refresh(); }, 5000); return () => clearInterval(t); }, [code, router]);
  return <div>{code ? <div className="rounded-lg border bg-surface p-5"><p>Enter this address and code in the companion on your PC:</p><p className="mt-2 text-muted">{location.origin}</p><p className="mt-2 font-book text-4xl font-semibold tracking-wider tabular-nums" data-testid="pairing-code">{code.code}</p><p className="hint mt-2">It works once, until {new Date(code.expiresAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.</p></div>
    : <Button tone="primary" disabled={a.pending} onClick={() => a.run(null as never)}>Pair a PC</Button>}{a.error && <Note tone="error" className="mt-3">{a.error.text}</Note>}</div>;
}
export const Unpair = ({ id, name }: { id: string; name: string }) => <Confirm label="Remove" small tone="quiet" title={`Remove ${name}?`} body="It can no longer send screenshots. Pictures it already sent stay." confirm="Remove" action={unpairDevice} input={id} />;
export function AddFolder({ root }: { root: string }) {
  const a = useAction(watchFolder);
  return <form className="max-w-xl" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; a.run(String(new FormData(f).get("path"))); f.reset(); }}><Field label="Folder to watch" hint={`Inside ${root} on the server. Leave empty to watch all of it.`}><input name="path" className="field" placeholder="ES-DE/screenshots" /></Field>{a.error && <Note tone="error" className="mt-3">{a.error.text}</Note>}<Button type="submit" className="mt-3" disabled={a.pending}>Watch this folder</Button></form>;
}
export const FolderButtons = ({ id, enabled }: { id: string; enabled: boolean }) => <div className="flex gap-2"><ActionButton small action={pauseFolder} input={{ id, enabled: !enabled }}>{enabled ? "Pause" : "Resume"}</ActionButton><Confirm label="Stop watching" small tone="quiet" title="Stop watching this folder?" body="Screenshots already collected stay, and nothing in the folder is touched." confirm="Stop watching" action={unwatchFolder} input={id} /></div>;
export const BackupNow = () => <ActionButton tone="primary" action={backupNow} input={undefined}>Back up now</ActionButton>;
export function CheckBackup({ name }: { name: string }) {
  const a = useAction(checkBackup, { success: "Complete and readable." });
  return <div className="flex flex-wrap items-center gap-2">{a.error && <span className="text-sm text-danger">{a.error.text}</span>}{a.done && <span className="text-sm text-good">{a.done}</span>}<Button small disabled={a.pending} onClick={() => a.run(name)}>{a.pending ? "Checking" : "Check"}</Button></div>;
}
