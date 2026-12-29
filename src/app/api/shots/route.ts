import { api, json } from "@/lib/api";
import { isUuid } from "@/lib/body";
import { listScreenshots } from "@/modules/screenshots/service";

/** For the editor's picker. */
export async function GET(request: Request) {
  return api(request, async (user) => {
    const p = new URL(request.url).searchParams, game = p.get("game");
    const rows = await listScreenshots(user.id, { gameId: isUuid(game) ? game : undefined, limit: 48, offset: Math.max(0, Number(p.get("offset")) || 0) });
    return json(rows.map(({ s, gameTitle }) => ({ id: s.id, width: s.width, height: s.height, capturedAt: s.capturedAt, caption: s.caption, status: s.status, name: s.originalFilename, gameTitle })));
  });
}
