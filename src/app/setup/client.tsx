"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createAccount, finishSetup, setSetupStep } from "@/app/actions/auth";
import { SelectionSettings } from "@/components/settings-forms";
import { Button, Field, Note } from "@/components/ui";
import { useAction } from "@/components/use-action";
import type { Settings } from "@/modules/settings/schema";

export function AccountForm({ zones }: { zones: string[] }) {
  const router = useRouter(), [zone, setZone] = useState("Europe/London"), [mismatch, setMismatch] = useState(false);
  const a = useAction(createAccount, { onDone: () => router.replace("/setup") });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser alone knows its timezone
  useEffect(() => { const here = Intl.DateTimeFormat().resolvedOptions().timeZone; if (zones.includes(here)) setZone(here); }, [zones]);
  return <form className="max-w-xl space-y-5" onSubmit={(e) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget), v = (k: string) => String(d.get(k));
    setMismatch(v("password") !== v("again"));
    if (v("password") === v("again")) a.run({ username: v("username"), password: v("password"), displayName: v("displayName"), timezone: v("timezone") });
  }}>
    <Field label="What should Gamebound call you?"><input name="displayName" className="field" required maxLength={60} autoComplete="nickname" autoFocus /></Field>
    <Field label="User name" hint="For signing in. Letters, numbers, dots and dashes."><input name="username" className="field" required autoComplete="username" autoCapitalize="none" /></Field>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Password" hint="At least 10 characters."><input name="password" type="password" className="field" required minLength={10} autoComplete="new-password" /></Field><Field label="Password again"><input name="again" type="password" className="field" required autoComplete="new-password" /></Field></div>
    <Field label="Timezone" hint="Decides when a new month begins and which day an entry belongs to."><select name="timezone" className="field" value={zone} onChange={(e) => setZone(e.target.value)}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</select></Field>
    {mismatch && <Note tone="error">The two passwords are different.</Note>}{a.error && <Note tone="error">{a.error.text}</Note>}
    <Button type="submit" tone="primary" disabled={a.pending}>{a.pending ? "Creating your account" : "Create account"}</Button>
  </form>;
}
export function StepButtons({ step, last, ready }: { step: number; last: number; ready: boolean }) {
  const router = useRouter(), go = useAction(setSetupStep, {}), done = useAction(finishSetup as (i: null) => ReturnType<typeof finishSetup>, { onDone: () => router.push("/") });
  const to = (n: number) => { go.run(n); router.push(`/setup?step=${n}`); };
  return <div className="mt-10 border-t pt-6">{done.error && <Note tone="error" className="mb-4">{done.error.text}</Note>}<div className="flex flex-wrap items-center gap-2">
    {step > 2 && <Button tone="quiet" onClick={() => to(step - 1)}>Back</Button>}
    {step < last ? <Button tone={ready ? "primary" : "plain"} onClick={() => to(step + 1)}>{ready ? "Continue" : "Skip for now"}</Button> : <Button tone="primary" disabled={done.pending} onClick={() => done.run(null)}>{ready ? "Go to Gamebound" : "Finish and choose later"}</Button>}
    {step < last && <Button tone="quiet" className="ml-auto" disabled={done.pending} onClick={() => done.run(null)}>Leave setup</Button>}</div></div>;
}
export function SetupSelection({ settings }: { settings: Pick<Settings, "selection" | "economy" | "reroll"> }) {
  return <SelectionSettings settings={settings} label="Save preferences" />;
}
