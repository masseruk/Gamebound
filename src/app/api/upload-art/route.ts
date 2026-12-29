import { revalidatePath } from "next/cache";
import { api, json } from "@/lib/api";
import { isUuid, readBody } from "@/lib/body";
import { env } from "@/lib/env";
import { setCustomArt } from "@/modules/metadata/artwork";

export async function POST(request: Request) {
  return api(request, async (user) => {
    const p = new URL(request.url).searchParams, game = p.get("game"), kind = p.get("kind");
    if (!isUuid(game) || (kind !== "cover" && kind !== "banner")) return json({ error: "Choose a game first." }, 400);
    await setCustomArt(user.id, game, kind, await readBody(request, env.maxUploadBytes));
    revalidatePath("/", "layout");
    return json({ ok: true });
  });
}
