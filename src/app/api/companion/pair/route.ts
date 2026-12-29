import { z } from "zod";
import { UserError } from "@/lib/errors";
import { log } from "@/lib/log";
import { rateLimit } from "@/modules/auth/service";
import { redeemPairingCode } from "@/modules/screenshots/devices";

export async function POST(request: Request) {
  try {
    await rateLimit("pair", 20, 600);
    const parsed = z.object({ code: z.string().max(20), name: z.string().max(80) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Send a pairing code and a device name." }, { status: 400 });
    return Response.json(await redeemPairingCode(parsed.data.code, parsed.data.name), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.code === "rate_limited" ? 429 : 400 });
    log.error("Pairing failed", e);
    return Response.json({ error: "The server could not do that." }, { status: 500 });
  }
}
