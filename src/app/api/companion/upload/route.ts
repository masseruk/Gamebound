import { UserError } from "@/lib/errors";
import { readBody } from "@/lib/body";
import { companion } from "@/lib/companion";
import { sha256 } from "@/lib/crypto";
import { env } from "@/lib/env";
import { ingest } from "@/modules/screenshots/service";
import { getPrefs } from "@/modules/settings/service";

export const POST = async (request: Request) => companion(request, async (d) => {
  const p = new URL(request.url).searchParams, data = await readBody(request, env.maxUploadBytes);
  const expected = p.get("sha256"), appId = p.get("app"), modified = Number(p.get("modified"));
  if (expected && expected !== sha256(data)) throw new UserError("The file was damaged on the way. Send it again.");
  const { timezone } = await getPrefs(d.userId);
  const r = await ingest(d.userId, { data, filename: p.get("name") ?? "screenshot", source: "companion", tz: timezone, deviceId: d.id, appId: appId && /^\d+$/.test(appId) ? appId : null, sourcePath: p.get("path"), modifiedAt: modified > 0 ? new Date(modified) : null });
  return { id: r.screenshot.id, duplicate: r.duplicate };
});
