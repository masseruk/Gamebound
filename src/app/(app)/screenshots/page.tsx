import type { Metadata } from "next";
import { ShotGrid } from "@/components/shot-grid";
import { Empty, LinkButton, PageHeader } from "@/components/ui";
import { UploadButton } from "@/components/upload";
import { plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { gridShots } from "@/lib/shots";
import { countScreenshots, listScreenshots } from "@/modules/screenshots/service";

export const metadata: Metadata = { title: "Screenshots" };
const SIZE = 60;
export default async function Screenshots({ searchParams }: { searchParams: Promise<{ show?: string; page?: string }> }) {
  const user = await requireUser(), s = await searchParams, page = Math.max(1, Number(s.page) || 1), show = s.show === "favourites" || s.show === "none" || s.show === "dismissed" ? s.show : "all";
  const status = show === "dismissed" ? ["dismissed" as const] : ["library" as const];
  const [rows, waiting] = await Promise.all([listScreenshots(user.id, { status, favourite: show === "favourites", gameId: show === "none" ? null : undefined, limit: SIZE + 1, offset: (page - 1) * SIZE }), countScreenshots(user.id, ["inbox"])]);
  const more = rows.length > SIZE, tab = (k: string, l: string) => <LinkButton key={k} small className="min-h-11" tone={show === k ? "primary" : "plain"} aria-current={show === k ? "page" : undefined} href={k === "all" ? "/screenshots" : `/screenshots?show=${k}`}>{l}</LinkButton>, at = (n: number) => `/screenshots?${show === "all" ? "" : `show=${show}&`}page=${n}`;
  return <><PageHeader title="Screenshots" intro={show === "dismissed" ? "These were cleared from the inbox. The files are still here." : undefined}>{waiting > 0 && <LinkButton href="/screenshots/inbox">{plural(waiting, "new screenshot")}</LinkButton>}<UploadButton tone="primary" /></PageHeader>
    <nav aria-label="Show" className="mb-4 flex flex-wrap gap-2">{tab("all", "All")}{tab("favourites", "Favourites")}{tab("none", "No game")}{tab("dismissed", "Dismissed")}</nav>
    {rows.length ? <ShotGrid key={show + page} shots={gridShots(rows.slice(0, SIZE), user.tz)} /> : <Empty title={show === "all" ? "No screenshots yet" : "None here"} action={show === "all" ? <LinkButton href="/settings/screenshots">Collect them automatically</LinkButton> : undefined}>{show === "all" ? "Add some, or let the Windows companion or a watched folder bring them in." : ""}</Empty>}
    {(page > 1 || more) && <nav aria-label="Pages" className="mt-8 flex justify-between">{page > 1 ? <LinkButton href={at(page - 1)}>Newer</LinkButton> : <span />}{more && <LinkButton href={at(page + 1)}>Older</LinkButton>}</nav>}</>;
}
