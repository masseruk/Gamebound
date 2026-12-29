import type { Metadata } from "next";
import { ShotGrid } from "@/components/shot-grid";
import { Empty, LinkButton, PageHeader, Section } from "@/components/ui";
import { plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { gridShots } from "@/lib/shots";
import { formatDate } from "@/lib/time";
import { inboxGroups, listScreenshots } from "@/modules/screenshots/service";

export const metadata: Metadata = { title: "Screenshot inbox" };
export default async function Inbox() {
  const user = await requireUser(), groups = (await inboxGroups(user.id)).slice(0, 12);
  const lists = await Promise.all(groups.map((g) => listScreenshots(user.id, { status: ["inbox"], gameId: g.gameId, limit: 60 })));
  const day = (d: Date | null) => (d ? formatDate(d, user.tz, "d LLL yyyy") : "");
  return <><PageHeader title="New screenshots" intro="Found by your PC companion or a watched folder. Keep the ones you want. Dismissing only clears them from here; the file stays." />
    {groups.length ? groups.map((g, i) => <Section key={g.gameId ?? "none"} title={g.title ?? "Not matched to a game"} action={<span className="hint">{plural(g.n, "picture")}, {day(g.from)}{day(g.from) !== day(g.to) ? ` to ${day(g.to)}` : ""}</span>}><ShotGrid key={lists[i].length} inbox shots={gridShots(lists[i], user.tz)} />{g.n > 60 && <p className="hint mt-3">The first 60 are shown. The rest appear as you sort these.</p>}</Section>) : <Empty title="Nothing is waiting" action={<><LinkButton href="/screenshots">All screenshots</LinkButton><LinkButton href="/settings/screenshots">Set up collection</LinkButton></>}>New pictures arrive here to be sorted.</Empty>}</>;
}
