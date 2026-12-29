import { api } from "@/lib/api";
import { isUuid } from "@/lib/body";
import { getImage } from "@/modules/screenshots/service";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response(null, { status: 404 });
  return api(request, async (user) => {
    const url = new URL(request.url), width = Number(url.searchParams.get("w")) || null;
    const image = await getImage(user.id, id, width).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT" || /missing/i.test(e.message)) return null; throw e; });
    if (!image) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(image.data), { headers: {
      "content-type": image.mime, "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'",
      ...(url.searchParams.has("download") ? { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(image.name)}` } : {}),
    } });
  });
}
