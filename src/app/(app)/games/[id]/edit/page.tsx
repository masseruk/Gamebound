import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EditGame } from "@/components/metadata-form";
import { LinkButton, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { games } from "@/db/schema";
import { isUuid } from "@/lib/body";
import { requireUser } from "@/lib/session";
import { getAccount } from "@/modules/integrations/service";
import { facets } from "@/modules/library/service";
import { lockedFields } from "@/modules/metadata/service";
import { and, eq, isNull } from "drizzle-orm";

export const metadata: Metadata = { title: "Edit details" };
export default async function Edit({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, user = await requireUser(), [g] = isUuid(id) ? await db.select().from(games).where(and(eq(games.id, id), eq(games.userId, user.id), isNull(games.deletedAt))) : [];
  if (!g) notFound();
  const [locked, f, igdb] = await Promise.all([lockedFields(id), facets(user.id), getAccount(user.id, "igdb")]), names = (l: { value: string }[]) => l.map((x) => x.value);
  return <><PageHeader title={`Edit ${g.title}`}><LinkButton href={`/games/${id}`}>Back to the game</LinkButton></PageHeader>
    <EditGame key={g.updatedAt.getTime()} gameId={id} locked={locked} igdb={!!igdb?.enabled} suggest={{ genres: names(f.genres), developers: names(f.developers), publishers: names(f.publishers), franchises: names(f.franchises), themes: names(f.themes) }}
      initial={{ title: g.title, kind: g.kind, description: g.description, releaseDate: g.releaseDate, developers: g.developers, publishers: g.publishers, genres: g.genres, themes: g.themes, franchises: g.franchises, countries: g.countries, singlePlayer: g.singlePlayer, multiplayer: g.multiplayer, ttbMain: g.ttbMain, ttbExtra: g.ttbExtra, ttbComplete: g.ttbComplete }} /></>;
}
