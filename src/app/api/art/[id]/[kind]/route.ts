import { api } from "@/lib/api";
import { isUuid } from "@/lib/body";
import { gameArt } from "@/modules/metadata/artwork";

/** Addresses carry a version (?v=) that changes with the artwork, so browsers may keep them for good. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await ctx.params;
  if (!isUuid(id) || (kind !== "cover" && kind !== "banner")) return new Response(null, { status: 404 });
  return api(request, async (user) => {
    const image = await gameArt(user.id, id, kind, Number(new URL(request.url).searchParams.get("w")) || 320);
    if (!image) return new Response(null, { status: 404, headers: { "cache-control": "private, max-age=600" } });
    return new Response(new Uint8Array(image), { headers: { "content-type": "image/webp", "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
  });
}
