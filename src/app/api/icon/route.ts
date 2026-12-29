import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { achievements } from "@/db/schema";
import { api } from "@/lib/api";
import { remoteImage } from "@/modules/metadata/artwork";

/** Serves only addresses already stored against one of the user's achievements, so it is not an open proxy. */
export const GET = async (request: Request) => api(request, async (user) => {
  const url = new URL(request.url).searchParams.get("u") ?? "";
  const [known] = await db.select({ id: achievements.id }).from(achievements).where(and(eq(achievements.userId, user.id), or(eq(achievements.iconUrl, url), eq(achievements.iconLockedUrl, url)))).limit(1);
  const image = known ? await remoteImage(user.id, url, 160) : null;
  return image ? new Response(new Uint8Array(image), { headers: { "content-type": "image/webp", "cache-control": "private, max-age=31536000, immutable" } }) : new Response(null, { status: 404 });
});
