import { hash, verify } from "@node-rs/argon2";
import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { authSessions, coinAccounts, coinTransactions, rateLimits, users } from "@/db/schema";
import { now } from "@/lib/clock";
import { randomToken, sha256 } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { defaultSettings } from "@/modules/settings/schema";
import { setTimezone } from "@/modules/settings/service";
import { seedAwardCategories } from "@/modules/awards/service";
import { seedThemes } from "@/modules/challenge/themes";

export const SESSION_COOKIE = "gb_session";
export const SESSION_DAYS = 30;
const DUMMY_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$kf3wJ7PQ9n4Cz2mUqYpTm0tV7lYw7m0zJ7m8vVhVq2k";

export const hasAnyUser = async () => (await db.select({ id: users.id }).from(users).limit(1)).length > 0;

export async function createFirstUser(input: { username: string; password: string; displayName: string; timezone: string }) {
  const passwordHash = await hash(input.password);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(727002)`);
    if ((await tx.select({ id: users.id }).from(users).limit(1)).length) throw new UserError("An administrator account already exists. Sign in instead.");
    const [user] = await tx.insert(users).values({
      username: input.username.toLowerCase(), passwordHash, displayName: input.displayName, isAdmin: true, setupStep: 2,
    }).returning();
    await setTimezone(user.id, input.timezone, tx);
    const start = defaultSettings().economy.startingBalance;
    await tx.insert(coinAccounts).values({ userId: user.id, balance: start });
    await tx.insert(coinTransactions).values({
      userId: user.id, type: "opening_balance", amount: start, balanceBefore: 0, balanceAfter: start,
      reason: "Opening balance", createdAt: now(), idempotencyKey: "opening",
    });
    await seedAwardCategories(user.id, tx);
    await seedThemes(user.id, tx);
    return user;
  });
}

/** Counts an attempt and throws once the window is full. */
export async function rateLimit(key: string, max: number, windowSeconds: number) {
  const [row] = await db.insert(rateLimits).values({ key, count: 1, windowStart: new Date() }).onConflictDoUpdate({
    target: rateLimits.key,
    set: {
      count: sql`case when ${rateLimits.windowStart} < now() - make_interval(secs => ${windowSeconds}) then 1 else ${rateLimits.count} + 1 end`,
      windowStart: sql`case when ${rateLimits.windowStart} < now() - make_interval(secs => ${windowSeconds}) then now() else ${rateLimits.windowStart} end`,
    },
  }).returning();
  if (row.count > max) throw new UserError("Too many attempts. Wait a few minutes and try again.", "rate_limited");
}
export const clearRateLimit = (key: string) => db.delete(rateLimits).where(eq(rateLimits.key, key));

export async function verifyLogin(username: string, password: string) {
  const [user] = await db.select().from(users).where(eq(users.username, username.toLowerCase()));
  // Spend the same time whether or not the name exists.
  const ok = await verify(user?.passwordHash ?? DUMMY_HASH, password).catch(() => false);
  return user && ok ? user : null;
}

export async function createSession(userId: string, userAgent: string | null) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(authSessions).values({ tokenHash: sha256(token), userId, userAgent: userAgent?.slice(0, 300), expiresAt });
  await db.delete(authSessions).where(lt(authSessions.expiresAt, new Date()));
  return { token, expiresAt };
}

export async function readSession(token: string) {
  const tokenHash = sha256(token);
  const [row] = await db.select({ user: users, lastSeenAt: authSessions.lastSeenAt }).from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(and(eq(authSessions.tokenHash, tokenHash), gt(authSessions.expiresAt, new Date())));
  if (!row) return null;
  if (Date.now() - row.lastSeenAt.getTime() > 3_600_000) {
    await db.update(authSessions).set({ lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) })
      .where(eq(authSessions.tokenHash, tokenHash));
  }
  return row.user;
}
export const endSession = (token: string) => db.delete(authSessions).where(eq(authSessions.tokenHash, sha256(token)));
export const listSessions = (userId: string) => db.select().from(authSessions).where(eq(authSessions.userId, userId));
export const endOtherSessions = (userId: string, token: string) =>
  db.delete(authSessions).where(and(eq(authSessions.userId, userId), ne(authSessions.tokenHash, sha256(token))));

export async function setPassword(userId: string, password: string) {
  await db.update(users).set({ passwordHash: await hash(password) }).where(eq(users.id, userId));
}
export async function changePassword(userId: string, current: string, next: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || !(await verify(user.passwordHash, current))) throw new UserError("Your current password is not correct.");
  await setPassword(userId, next);
}
