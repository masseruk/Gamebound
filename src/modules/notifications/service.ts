import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import nodemailer from "nodemailer";
import * as webpush from "web-push";
import { db, type Q } from "@/db";
import { integrationAccounts, notificationDeliveries, notifications, pushSubscriptions } from "@/db/schema";
import { now } from "@/lib/clock";
import { APP_NAME } from "@/lib/brand";
import { decryptJson } from "@/lib/crypto";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { fetchUrl, HttpError } from "@/lib/http";
import { enqueue } from "@/modules/jobs/service";
import type { Channel, NotificationType } from "@/modules/settings/schema";
import { getPrefs } from "@/modules/settings/service";

type Message = { type: NotificationType; key: string; title: string; body: string; url?: string };

/** Creates a notification at most once per key and queues its deliveries. Safe to call on every tick. */
export async function notify(userId: string, message: Message, q: Q = db) {
  const flags = (await getPrefs(userId, q)).settings.notifications.types[message.type];
  if (!Object.values(flags).some(Boolean)) return null;
  const [row] = await q.insert(notifications).values({
    userId, createdAt: now(), type: message.type, title: message.title, body: message.body, url: message.url ?? null, dedupeKey: message.key, readAt: flags.app ? null : new Date(),
  }).onConflictDoNothing().returning();
  if (!row) return null;
  for (const channel of ["push", "ntfy", "email"] as const) {
    if (!flags[channel]) continue;
    await q.insert(notificationDeliveries).values({ notificationId: row.id, channel }).onConflictDoNothing();
    await enqueue("deliver_notification", { notificationId: row.id, channel }, { uniqueKey: `deliver:${row.id}:${channel}` }, q);
  }
  return row;
}

export const listNotifications = (userId: string, limit = 60) =>
  db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(limit);
export const unreadCount = async (userId: string) =>
  (await db.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, userId), isNull(notifications.readAt))))[0].n;
export const markRead = (userId: string, id?: string) =>
  db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, userId), isNull(notifications.readAt), id ? eq(notifications.id, id) : undefined));

let vapid: { publicKey: string; privateKey: string } | null = null;
export function vapidKeys() {
  if (vapid) return vapid;
  const file = path.join(env.configDir, "vapid.json");
  if (!existsSync(file)) {
    mkdirSync(env.configDir, { recursive: true });
    try { writeFileSync(file, JSON.stringify(webpush.generateVAPIDKeys()), { mode: 0o600, flag: "wx" }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  }
  vapid = JSON.parse(readFileSync(file, "utf8")) as { publicKey: string; privateKey: string };
  return vapid;
}

export async function savePushSubscription(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent: string | null) {
  if (!sub.endpoint.startsWith("https://")) throw new UserError("That push address is not valid.");
  await db.insert(pushSubscriptions).values({ userId, endpoint: sub.endpoint, keys: sub.keys, userAgent })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, keys: sub.keys, userAgent } });
}

async function channelAccount<T>(userId: string, provider: "ntfy" | "smtp") {
  const [row] = await db.select().from(integrationAccounts).where(and(eq(integrationAccounts.userId, userId), eq(integrationAccounts.provider, provider), eq(integrationAccounts.enabled, true)));
  return row ? { config: row.config as T, secrets: (row.secrets ? decryptJson(row.secrets) : {}) as Record<string, string | undefined> } : null;
}

export async function send(userId: string, channel: Channel, message: { title: string; body: string; url?: string | null; tag?: string }) {
  const link = message.url ? env.baseUrl + message.url : env.baseUrl;
  if (channel === "push") {
    const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    if (!subs.length) return "No browser has push notifications switched on.";
    const { publicKey, privateKey } = vapidKeys();
    const subject = env.baseUrl.startsWith("https://") ? env.baseUrl : "mailto:admin@localhost.invalid";
    let delivered = 0, lastError: unknown;
    for (const sub of subs) {
      if (!sub.endpoint.startsWith("https://")) continue;
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify({ title: message.title, body: message.body, url: message.url ?? "/", tag: message.tag }), { vapidDetails: { subject, publicKey, privateKey }, TTL: 86_400, timeout: 15_000 });
        delivered++;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // The browser withdrew its permission; the subscription will never work again.
        if (status === 404 || status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
        else lastError = error;
      }
    }
    if (!delivered && lastError) throw new HttpError("The push service did not accept the notification.", (lastError as { statusCode?: number }).statusCode);
    return null;
  }
  if (channel === "ntfy") {
    const account = await channelAccount<{ url: string; topic: string }>(userId, "ntfy");
    if (!account) return "ntfy is not set up.";
    const r = await fetchUrl(new URL(account.config.url).href, {
      method: "POST", allowPrivate: true,
      headers: { "content-type": "application/json", ...(account.secrets.token ? { authorization: `Bearer ${account.secrets.token}` } : {}) },
      body: JSON.stringify({ topic: account.config.topic, title: message.title, message: message.body, click: link }),
    });
    if (r.status >= 400) throw new HttpError(`ntfy answered with status ${r.status}.`, r.status);
    return null;
  }
  if (channel === "email") {
    const account = await channelAccount<{ host: string; port: number; secure: boolean; user: string | null; from: string; to: string }>(userId, "smtp");
    if (!account) return "Email is not set up.";
    const { host, port, secure, user, from, to } = account.config;
    const transport = nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass: account.secrets.password } : undefined, connectionTimeout: 15_000, socketTimeout: 20_000 });
    await transport.sendMail({ from, to, subject: `${APP_NAME}: ${message.title}`, text: `${message.body}\n\n${link}` });
    return null;
  }
  return null;
}

export async function deliver(notificationId: string, channel: Channel) {
  const [row] = await db.select({ n: notifications, d: notificationDeliveries }).from(notificationDeliveries).innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
    .where(and(eq(notificationDeliveries.notificationId, notificationId), eq(notificationDeliveries.channel, channel)));
  if (!row || row.d.status === "sent") return;
  const where = and(eq(notificationDeliveries.notificationId, notificationId), eq(notificationDeliveries.channel, channel));
  try {
    const skipped = await send(row.n.userId, channel, { ...row.n, tag: row.n.dedupeKey });
    await db.update(notificationDeliveries).set(skipped ? { status: "failed", error: skipped } : { status: "sent", sentAt: new Date(), error: null }).where(where);
  } catch (error) {
    await db.update(notificationDeliveries).set({ status: "failed", error: (error as Error).message }).where(where);
    throw error;
  }
}
