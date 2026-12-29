import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { hasAnyUser, readSession, SESSION_COOKIE } from "@/modules/auth/service";
import { ensureMonth } from "@/modules/challenge/service";
import { getPrefs } from "@/modules/settings/service";

export const currentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? readSession(token) : null;
});

/** For pages: the signed-in user with preferences, or a redirect to where they need to go. */
export const requireUser = cache(async () => {
  const user = await currentUser();
  if (!user) redirect((await hasAnyUser()) ? "/login" : "/setup");
  const prefs = await getPrefs(user.id);
  // A month that has ended is closed before any part of a page is read, so no part shows it still open.
  if (user.setupCompletedAt) await ensureMonth(user.id, prefs);
  return { id: user.id, username: user.username, displayName: user.displayName, setupStep: user.setupStep, setupDone: !!user.setupCompletedAt, tz: prefs.timezone, settings: prefs.settings };
});
export type SessionUser = Awaited<ReturnType<typeof requireUser>>;

export async function setSessionCookie(token: string, expires: Date) {
  const h = await headers();
  const https = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim() === "https";
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: https, path: "/", expires });
}
export async function clientKey() {
  const h = await headers();
  return (process.env.TRUST_PROXY === "true" && h.get("x-forwarded-for")?.split(",")[0].trim()) || "direct";
}
