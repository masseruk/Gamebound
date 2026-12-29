"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { none, run, type Result } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { log } from "@/lib/log";
import { clientKey, setSessionCookie } from "@/lib/session";
import { isTimezone } from "@/lib/time";
import { changePassword, clearRateLimit, createFirstUser, createSession, endOtherSessions, endSession, rateLimit, SESSION_COOKIE, verifyLogin } from "@/modules/auth/service";
import { setTimezone } from "@/modules/settings/service";

const username = z.string().trim().min(2, "Use at least 2 characters for the user name.").max(40).regex(/^[\w.-]+$/, "User names can contain letters, numbers, dots and dashes.");
const password = z.string().min(10, "Use at least 10 characters for the password.").max(200);
const displayName = z.string().trim().min(1, "Enter a display name.").max(60);
const timezone = z.string().refine(isTimezone, "That timezone is not recognised.");

async function open<S extends z.ZodType>(schema: S, input: unknown, fn: (d: z.output<S>) => Promise<void>): Promise<Result> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  try { await fn(parsed.data); return { ok: true, data: null }; } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message, code: e.code };
    log.error("Sign-in action failed", e);
    return { ok: false, error: "The server could not do that. Check that the database is running." };
  }
}
const signIn = async (userId: string) => { const s = await createSession(userId, (await headers()).get("user-agent")); await setSessionCookie(s.token, s.expiresAt); };

export const createAccount = async (input: unknown) => open(z.object({ username, password, displayName, timezone }), input, async (d) => {
  await rateLimit(`setup:${await clientKey()}`, 20, 600);
  await signIn((await createFirstUser(d)).id);
});

export const login = async (input: unknown) => open(z.object({ username: z.string().max(100), password: z.string().max(200) }), input, async (d) => {
  const keys = [`login:ip:${await clientKey()}`, `login:user:${d.username.toLowerCase()}`];
  await rateLimit(keys[0], 30, 900);
  await rateLimit(keys[1], 10, 900);
  const user = await verifyLogin(d.username, d.password);
  if (!user) throw new UserError("That user name and password do not match.");
  await clearRateLimit(keys[1]);
  await signIn(user.id);
});

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await endSession(token);
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
export const updatePassword = async (input: unknown) => run(z.object({ current: z.string().max(200), next: password }), input, async (u, d) => {
  await rateLimit(`password:${u.id}`, 10, 900);
  await changePassword(u.id, d.current, d.next);
  await endOtherSessions(u.id, (await cookies()).get(SESSION_COOKIE)!.value);
});
export const signOutOthers = async () => run(none, null, async (u) => { await endOtherSessions(u.id, (await cookies()).get(SESSION_COOKIE)!.value); });
export const updateProfile = async (input: unknown) => run(z.object({ displayName, timezone }), input, async (u, d) => {
  await db.update(users).set({ displayName: d.displayName }).where(eq(users.id, u.id));
  await setTimezone(u.id, d.timezone);
});
export const setSetupStep = async (input: unknown) => run(z.number().int().min(2).max(20), input, async (u, step) => { await db.update(users).set({ setupStep: step }).where(eq(users.id, u.id)); });
export const finishSetup = async () => run(none, null, async (u) => { await db.update(users).set({ setupCompletedAt: new Date() }).where(eq(users.id, u.id)); });
