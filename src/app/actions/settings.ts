"use server";
import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { integrationAccounts, pushSubscriptions } from "@/db/schema";
import { run, uuid } from "@/lib/action";
import { UserError } from "@/lib/errors";
import { HttpError } from "@/lib/http";
import { decryptJson } from "@/lib/crypto";
import { verifyBackup } from "@/modules/backup/service";
import { connect, disconnect, getAccount, requestSync } from "@/modules/integrations/service";
import { rommPlatforms, type RommConfig, type RommSecrets } from "@/modules/integrations/romm";
import { enqueue } from "@/modules/jobs/service";
import { markRead, savePushSubscription, send } from "@/modules/notifications/service";
import { createPairingCode, revokeDevice } from "@/modules/screenshots/devices";
import { addFolder, removeFolder, toggleFolder } from "@/modules/screenshots/folders";
import { settingsSchema } from "@/modules/settings/schema";
import { updateSettings } from "@/modules/settings/service";

export const saveSettings = async (input: unknown) => run(settingsSchema.partial(), input, async (u, patch) => {
  // Only sections that were actually sent; defaults for the rest must not overwrite what is stored.
  const sent = Object.keys((input ?? {}) as object);
  await updateSettings(u.id, Object.fromEntries(Object.entries(patch).filter(([k]) => sent.includes(k))));
});

const secret = z.string().trim().max(500).default("");
const lines = z.array(z.string().max(200)).max(300).default([]);
const web = z.string().trim().regex(/^https?:\/\/\S+$/i, "Enter a full address, starting with http:// or https://.");
const providers = {
  steam: z.object({ config: z.object({ steamId: z.string().trim().min(2, "Enter your Steam profile or ID.").max(200) }), secrets: z.object({ apiKey: secret }) }),
  romm: z.object({ config: z.object({ url: web, username: z.string().trim().max(200).nullish(), excludePlatforms: lines, includePlatforms: lines, syncHours: z.number().int().min(1).max(168).nullish() }), secrets: z.object({ token: secret, password: secret }) }),
  igdb: z.object({ config: z.object({}), secrets: z.object({ clientId: secret, clientSecret: secret }) }),
  ntfy: z.object({ config: z.object({ url: web, topic: z.string().trim().regex(/^[\w-]{1,64}$/, "Topics can contain letters, numbers, dashes and underscores.") }), secrets: z.object({ token: secret }) }),
  smtp: z.object({ config: z.object({ host: z.string().trim().min(1, "Enter the mail server.").max(200), port: z.number().int().min(1).max(65535), secure: z.boolean(), user: z.string().trim().max(200).nullable(), from: z.email("Enter a sender address."), to: z.email("Enter a recipient address.") }), secrets: z.object({ password: secret }) }),
} as const;
const provider = z.enum(["steam", "romm", "igdb", "ntfy", "smtp"]);

export const connectProvider = async (input: unknown) => run(z.object({ provider, values: z.unknown() }), input, async (u, d) => {
  const parsed = providers[d.provider].safeParse(d.values);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const { config, secrets } = parsed.data;
  // Changing the server means the old credentials must not be sent to the new one.
  const before = await getAccount(u.id, d.provider);
  if (before && "url" in config && new URL(config.url).origin !== new URL(String(before.config.url)).origin) await db.update(integrationAccounts).set({ secrets: null }).where(eq(integrationAccounts.id, before.id));
  const message = await connect(u.id, d.provider, config, secrets);
  if (d.provider === "steam" || d.provider === "romm") await requestSync(u.id, d.provider, "manual");
  return message;
});
export const disconnectProvider = async (input: unknown) => run(provider, input, async (u, p) => { await disconnect(u.id, p); });
export const pauseProvider = async (input: unknown) => run(z.object({ provider, enabled: z.boolean() }), input, async (u, d) => { await db.update(integrationAccounts).set({ enabled: d.enabled }).where(and(eq(integrationAccounts.userId, u.id), eq(integrationAccounts.provider, d.provider))); });
export const syncNow = async (input: unknown) => run(z.enum(["steam", "romm"]), input, async (u, p) => {
  if (!(await getAccount(u.id, p))) throw new UserError("Connect it first.");
  await requestSync(u.id, p, "manual");
});
export const listRommPlatforms = async () => run(z.unknown(), null, async (u) => {
  const a = await getAccount(u.id, "romm");
  if (!a) throw new UserError("Connect RomM first.");
  try { return (await rommPlatforms({ config: a.config as RommConfig, secrets: a.secrets ? decryptJson<RommSecrets>(a.secrets) : {} })).map((p) => p.name).sort(); } catch (e) { throw new UserError((e as Error).message); }
}, { refresh: false });
export const setRommPlatforms = async (input: unknown) => run(lines, input, async (u, excludePlatforms) => {
  const a = await getAccount(u.id, "romm");
  if (!a) throw new UserError("Connect RomM first.");
  await db.update(integrationAccounts).set({ config: { ...a.config, excludePlatforms } }).where(eq(integrationAccounts.id, a.id));
  await requestSync(u.id, "romm", "manual");
});

export const testChannel = async (input: unknown) => run(z.enum(["push", "ntfy", "email"]), input, async (u, channel) => {
  const problem = await send(u.id, channel, { title: "Test notification", body: "Notifications are working.", url: "/settings/notifications", tag: "test" }).catch((e) => {
    throw new UserError(e instanceof HttpError ? e.message : `It could not be sent: ${(e as Error).message}`);
  });
  if (problem) throw new UserError(problem);
}, { refresh: false });
export const subscribePush = async (input: unknown) => run(z.object({ endpoint: z.url(), keys: z.object({ p256dh: z.string().max(300), auth: z.string().max(100) }) }), input, async (u, d) => { await savePushSubscription(u.id, d, (await headers()).get("user-agent")); });
export const unsubscribePush = async (input: unknown) => run(z.string(), input, async (u, endpoint) => { await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, u.id), eq(pushSubscriptions.endpoint, endpoint))); });
export const readNotifications = async (input: unknown) => run(uuid.optional(), input, async (u, id) => { await markRead(u.id, id); });

export const pairDevice = async () => run(z.unknown(), null, (u) => createPairingCode(u.id), { refresh: false });
export const unpairDevice = async (input: unknown) => run(uuid, input, async (u, id) => { await revokeDevice(u.id, id); });
export const watchFolder = async (input: unknown) => run(z.string().trim().max(1000), input, async (u, path) => { const f = await addFolder(u.id, path); await enqueue("scan_folder", { folderId: f.id }, { uniqueKey: `scan:${f.id}`, maxAttempts: 1 }); });
export const unwatchFolder = async (input: unknown) => run(uuid, input, async (u, id) => { await removeFolder(u.id, id); });
export const pauseFolder = async (input: unknown) => run(z.object({ id: uuid, enabled: z.boolean() }), input, async (u, d) => { await toggleFolder(u.id, d.id, d.enabled); });

export const backupNow = async () => run(z.unknown(), null, async (u) => { await enqueue("backup", { trigger: "manual", includeMedia: u.settings.backup.includeMedia, keep: u.settings.backup.keep }, { uniqueKey: "backup", maxAttempts: 1 }); });
export const checkBackup = async (input: unknown) => run(z.string().max(60), input, async (_u, name) => { const p = await verifyBackup(name, { deep: false }).catch((e) => [(e as Error).message]); if (p.length) throw new UserError(p[0]); }, { refresh: false });
