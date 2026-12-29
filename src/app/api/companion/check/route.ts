import { z } from "zod";
import { UserError } from "@/lib/errors";
import { companion } from "@/lib/companion";
import { knownHashes } from "@/modules/screenshots/devices";

export const POST = async (request: Request) => companion(request, async (d) => {
  const parsed = z.object({ hashes: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(500) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new UserError("Send a list of SHA-256 hashes.");
  return { known: await knownHashes(d.userId, parsed.data.hashes) };
});
