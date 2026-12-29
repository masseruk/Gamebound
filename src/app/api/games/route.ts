import { api, json } from "@/lib/api";
import { searchGames } from "@/modules/library/service";

export async function GET(request: Request) {
  return api(request, async (user) => json(await searchGames(user.id, (new URL(request.url).searchParams.get("q") ?? "").slice(0, 200))));
}
