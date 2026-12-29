import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { EpicAbout, FileImport, GogAbout, IgdbAbout, IgdbForm, NtfyForm, PushForm, RommAbout, RommForm, SmtpForm, SteamAbout, SteamForm, SyncProgress } from "@/components/connections";
import { DrawSection } from "@/components/draw-section";
import { accentVars, Cover } from "@/components/game";
import { ReviewQueue } from "@/components/review-queue";
import { Empty, LinkButton, Note, cx } from "@/components/ui";
import { accountsFor } from "@/lib/accounts";
import { APP_NAME } from "@/lib/brand";
import { formatBytes, plural } from "@/lib/format";
import { currentUser, requireUser } from "@/lib/session";
import { hasAnyUser } from "@/modules/auth/service";
import { getCurrent } from "@/modules/challenge/service";
import { reviewQueue, reviewQueueCount } from "@/modules/library/service";
import { storageStatus } from "@/modules/settings/storage";
import { db } from "@/db";
import { gameOwnership } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { AccountForm, SetupSelection, StepButtons } from "./client";

export const metadata: Metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

const STEPS = ["Your account", "Storage", "Steam", "Epic Games", "GOG", "RomM", "Game details", "Notifications", "Your library", "Play history", "Monthly draw", "First game"];
const Page = ({ step, title, intro, children }: { step: number; title: string; intro: ReactNode; children: ReactNode }) => (
  <div style={accentVars(null)} className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 lg:grid lg:grid-cols-[13rem_1fr] lg:gap-16 lg:py-14">
    <div className="mb-8 lg:mb-0"><p className="mb-6 flex items-center gap-2.5 font-book text-lg font-semibold">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" width={30} height={30} />{APP_NAME}</p>
      <p className="hint lg:hidden">Step {step} of {STEPS.length}: {STEPS[step - 1]}</p>
      <ol className="hidden space-y-0.5 lg:block" aria-label="Setup steps">{STEPS.map((s, i) => <li key={s} aria-current={i + 1 === step ? "step" : undefined}>{step > 1 && i > 0 ? <Link href={`/setup?step=${i + 1}`} className={cx("flex min-h-9 items-center rounded-md px-3", i + 1 === step ? "bg-raised font-semibold text-accent" : "text-muted hover:text-text")}>{s}</Link> : <span className={cx("flex min-h-9 items-center rounded-md px-3", i + 1 === step ? "bg-raised font-semibold text-accent" : "text-muted")}>{s}</span>}</li>)}</ol></div>
    <main id="main" className="min-w-0"><h1 className="title">{title}</h1><div className="mt-3 mb-8 max-w-[62ch] text-muted">{intro}</div>{children}</main>
  </div>
);

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  if (!(await currentUser())) {
    if (await hasAnyUser()) redirect("/login");
    const zones = Intl.supportedValuesOf("timeZone");
    return <Page step={1} title={`Welcome to ${APP_NAME}`} intro="A home for your game library, one game a month to finish, and a journal to remember them by. Start with an account. It lives only on this server."><AccountForm zones={zones.includes("UTC") ? zones : ["UTC", ...zones]} /></Page>;
  }
  const user = await requireUser();
  if (user.setupDone) redirect("/");
  const step = Math.min(STEPS.length, Math.max(2, Number((await searchParams).step) || user.setupStep));
  const accounts = await accountsFor(user.id, user.tz);
  const body = await content(step, user, accounts);
  return <Page step={step} title={body.title} intro={body.intro}>{body.node}<StepButtons step={step} last={STEPS.length} ready={body.ready} /></Page>;
}

async function content(step: number, user: Awaited<ReturnType<typeof requireUser>>, accounts: Awaited<ReturnType<typeof accountsFor>>): Promise<{ title: string; intro: ReactNode; node: ReactNode; ready: boolean }> {
  const stores = async (s: "epic" | "gog") => (await db.select({ n: sql<number>`count(*) filter (where ${gameOwnership.storefront} = ${s})::int` }).from(gameOwnership).where(eq(gameOwnership.userId, user.id)))[0].n;
  switch (step) {
    case 2: {
      const places = await storageStatus();
      return { title: "Where things are kept", intro: "These folders are set when the container is started, so they are only checked here. The deployment guide shows how to move them.", ready: true, node: <><ul className="max-w-3xl divide-y border-y">{places.map((p) => <li key={p.variable} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[11rem_1fr_auto]"><span className="font-semibold">{p.name}</span><span className="min-w-0"><code className="text-sm break-all">{p.path}</code><span className="hint block">{p.about}</span></span><span className={cx("text-sm", p.ok ? "text-good" : p.variable === "WATCH_ROOT" ? "text-muted" : "text-danger")}>{p.ok ? `${formatBytes(p.free)} free` : p.variable === "WATCH_ROOT" ? "Not set up" : "Cannot be written to"}</span></li>)}</ul>{places.some((p) => !p.ok && p.variable !== "WATCH_ROOT") && <Note tone="error" className="mt-5">Gamebound cannot write to at least one folder. Check who owns it on the server, then reload this page.</Note>}</> };
    }
    case 3: return { title: "Connect Steam", intro: <SteamAbout />, ready: !!accounts.steam, node: <SteamForm account={accounts.steam ?? null} /> };
    case 4: { const n = await stores("epic"); return { title: "Add your Epic Games library", intro: <EpicAbout />, ready: n > 0, node: <><FileImport store="epic" />{n > 0 && <Note tone="good" className="mt-5">{plural(n, "Epic game")} in your library.</Note>}<div className="mt-6 max-w-xl"><SyncProgress /></div></> }; }
    case 5: { const n = await stores("gog"); return { title: "Add your GOG library", intro: <GogAbout />, ready: n > 0, node: <><FileImport store="gog" />{n > 0 && <Note tone="good" className="mt-5">{plural(n, "GOG game")} in your library.</Note>}<div className="mt-6 max-w-xl"><SyncProgress /></div></> }; }
    case 6: return { title: "Connect RomM", intro: <RommAbout />, ready: !!accounts.romm, node: <RommForm account={accounts.romm ?? null} /> };
    case 7: return { title: "Look up game details", intro: <IgdbAbout />, ready: !!accounts.igdb, node: <IgdbForm account={accounts.igdb ?? null} /> };
    case 8: return { title: "Notifications", intro: "Notifications always appear inside Gamebound. They can also reach you elsewhere, through any of these. You choose which events are sent in Settings.", ready: !!(accounts.ntfy || accounts.smtp), node: <div className="max-w-xl space-y-8"><section><h2 className="heading mb-3">On this device</h2><PushForm /></section>{(["ntfy", "smtp"] as const).map((p) => <details key={p} className="border-t pt-5" open={!!accounts[p]}><summary className="heading">{p === "ntfy" ? "ntfy" : "Email"}</summary><div className="mt-4">{p === "ntfy" ? <NtfyForm account={accounts.ntfy ?? null} /> : <SmtpForm account={accounts.smtp ?? null} />}</div></details>)}</div> };
    case 9: { const n = await db.$count(gameOwnership, eq(gameOwnership.userId, user.id)); return { title: "Bringing in your library", intro: "This runs in the background, so you can carry on or close the page. Details and artwork keep arriving afterwards. A large library can take an hour or more, because each service limits how fast it may be asked.", ready: n > 0, node: <div className="max-w-xl"><p className="mb-6 font-book text-3xl font-semibold tabular-nums">{plural(n, "game")} so far</p><SyncProgress showIdle /><p className="mt-8"><LinkButton href="/setup?step=9" tone="quiet" small className="-ml-3">Refresh the count</LinkButton></p></div> }; }
    case 10: {
      const [total, items] = await Promise.all([reviewQueueCount(user.id), reviewQueue(user.id, 50)]);
      return { title: "Have you played these?", intro: "Nothing says whether you have played these games. Until you do, they are kept out of the monthly draw, so an old favourite is never presented as new. There is no need to finish now. The list stays in your library.", ready: total === 0, node: total ? <><p className="mb-2 font-semibold">{plural(total, "game")} to confirm</p><ReviewQueue items={items} total={total} /></> : <Empty title="Nothing to confirm">Every game has a known history.</Empty> };
    }
    case 11: return { title: "How the monthly draw works", intro: "On the first of each month you can draw five games you have never played, and choose one to finish. Everything here can be changed later.", ready: true, node: <SetupSelection settings={{ selection: user.settings.selection, economy: user.settings.economy, reroll: user.settings.reroll }} /> };
    default: {
      const { challenge, theme, current } = await getCurrent(user.id, { timezone: user.tz, settings: user.settings });
      return { title: current ? "Your first Game of the Month" : "Choose your first game", intro: current ? "It is yours until the month ends. Write about it as you go." : "Narrow it down if you like, then draw.", ready: !!current, node: current ? <div className="flex items-end gap-6"><Cover game={current.game} sizes="12rem" className="w-40 sm:w-48" eager /><p className="font-book text-2xl font-semibold">{current.game.title}</p></div> : <DrawSection user={user} challenge={challenge} theme={theme} /> };
    }
  }
}
