import { eq, and } from "drizzle-orm";
import { db } from "@/db";
import { games } from "@/db/schema";
import { api, json } from "@/lib/api";
import { isUuid, readBody } from "@/lib/body";
import { env } from "@/lib/env";
import { ingest } from "@/modules/screenshots/service";

/** One image per request, sent as the raw body, so a failure affects only that image. */
export async function POST(request: Request) {
  return api(request, async (user) => {
    const p = new URL(request.url).searchParams, game = p.get("game"), modified = Number(p.get("modified"));
    const gameId = isUuid(game) && (await db.$count(games, and(eq(games.id, game), eq(games.userId, user.id)))) ? game : null;
    const { screenshot: s, duplicate } = await ingest(user.id, {
      data: await readBody(request, env.maxUploadBytes), filename: p.get("name") ?? "screenshot", source: "upload", tz: user.tz, gameId, modifiedAt: modified > 0 ? new Date(modified) : null,
    });
    return json({ id: s.id, width: s.width, height: s.height, duplicate });
  });
}
