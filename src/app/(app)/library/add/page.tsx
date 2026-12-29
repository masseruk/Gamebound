import type { Metadata } from "next";
import { AddGame } from "@/components/metadata-form";
import { FileImport, SyncProgress } from "@/components/connections";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getAccount } from "@/modules/integrations/service";
import { facets } from "@/modules/library/service";

export const metadata: Metadata = { title: "Add a game" };
const COMMON = ["PC", "PlayStation", "PlayStation 2", "PlayStation 3", "PlayStation 4", "PlayStation 5", "PSP", "PS Vita", "Xbox", "Xbox 360", "Xbox One", "Xbox Series X|S", "NES", "SNES", "Nintendo 64", "GameCube", "Wii", "Wii U", "Nintendo Switch", "Nintendo Switch 2", "Game Boy", "Game Boy Color", "Game Boy Advance", "Nintendo DS", "Nintendo 3DS", "Mega Drive", "Dreamcast", "Saturn", "Arcade", "iOS", "Android", "Mac"];
export default async function Add() {
  const user = await requireUser(), [f, igdb] = await Promise.all([facets(user.id), getAccount(user.id, "igdb")]), names = (l: { value: string }[]) => l.map((x) => x.value);
  return <><PageHeader title="Add a game" intro="For anything Gamebound cannot find by itself: discs, cartridges, consoles." /><AddGame igdb={!!igdb?.enabled} platforms={[...new Set([...names(f.platforms), ...COMMON])]} suggest={{ genres: names(f.genres), developers: names(f.developers), publishers: names(f.publishers), franchises: names(f.franchises), themes: names(f.themes) }} />
    <details className="mt-14 max-w-3xl border-t pt-6"><summary className="heading">Add many from a file</summary><p className="mt-3 mb-5 text-muted">A CSV or JSON file with a Title column. Platform, Hours, Genres, Developer, Release date and Last played are used if they are there.</p><FileImport store="manual" /><div className="mt-5"><SyncProgress /></div></details></>;
}
