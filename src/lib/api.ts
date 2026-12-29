import "server-only";
import { unstable_rethrow } from "next/navigation";
import { UserError } from "./errors";
import { log } from "./log";
import { currentUser } from "./session";
import { getPrefs } from "@/modules/settings/service";

export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

/** Route handlers get no built-in cross-site protection, so writes must come from this site. */
export function sameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try { return new URL(origin).host === host; } catch { return false; }
}

export type ApiUser = { id: string; tz: string; settings: Awaited<ReturnType<typeof getPrefs>>["settings"] };

export async function api(request: Request, fn: (user: ApiUser) => Promise<Response>): Promise<Response> {
  try {
    const user = await currentUser();
    if (!user) return json({ error: "Sign in first." }, 401);
    if (request.method !== "GET" && request.method !== "HEAD" && !sameOrigin(request)) return json({ error: "Cross-site request refused." }, 403);
    const prefs = await getPrefs(user.id);
    return await fn({ id: user.id, tz: prefs.timezone, settings: prefs.settings });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof UserError) return json({ error: error.message }, 400);
    log.error("API request failed", error);
    return json({ error: "Something went wrong on the server." }, 500);
  }
}
