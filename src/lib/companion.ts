import "server-only";
import { UserError } from "./errors";
import { log } from "./log";
import { deviceFromRequest } from "@/modules/screenshots/devices";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
/** Requests from the Windows companion carry a device token, never a session cookie. */
export async function companion(request: Request, fn: (device: NonNullable<Awaited<ReturnType<typeof deviceFromRequest>>>) => Promise<unknown>) {
  try {
    const device = await deviceFromRequest(request, "screenshots:write");
    if (!device) return json({ error: "This device is not paired, or its access was revoked." }, 401);
    return json(await fn(device));
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 422);
    log.error("Companion request failed", e);
    return json({ error: "The server could not do that." }, 500);
  }
}
