import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { gameOwnership, games, integrationAccounts, playthroughs, syncRuns, type Storefront } from "@/db/schema";
import { now } from "@/lib/clock";
import { decryptJson, encryptJson } from "@/lib/crypto";
import { UserError } from "@/lib/errors";
import { HttpError } from "@/lib/http";
import { log } from "@/lib/log";
import { dayKey } from "@/lib/time";
import { storeAchievements } from "@/modules/achievements/service";
import { enqueue } from "@/modules/jobs/service";
import { mergeInto } from "@/modules/library/duplicates";
import { importItems, wereSeparated, type LibraryItem } from "@/modules/library/importer";
import { gamesNeedingMetadata, resolveMetadata, saveMetadata } from "@/modules/metadata/service";
import type { GameMetadata } from "@/modules/metadata/types";
import { notify } from "@/modules/notifications/service";
import { getPrefs } from "@/modules/settings/service";
import { confidentMatch, igdb, mapIgdbGame, type IgdbCredentials } from "./igdb";
import { romm } from "./romm";
import { steam } from "./steam";
import { CredentialError, PrivacyError, type LibraryProvider } from "./types";

export const PROVIDERS: Record<string, LibraryProvider> = { steam, romm } as unknown as Record<string, LibraryProvider>;
export const PROVIDER_LABEL: Record<string, string> = { steam: "Steam", romm: "RomM", igdb: "IGDB", epic: "Epic Games", gog: "GOG", manual: "File import", ntfy: "ntfy", smtp: "Email" };

export async function getAccount(userId: string, provider: string) {
  const [row] = await db.select().from(integrationAccounts).where(and(eq(integrationAccounts.userId, userId), eq(integrationAccounts.provider, provider)));
  return row ?? null;
}
const secretsOf = (row: { secrets: string | null }) => (row.secrets ? decryptJson<Record<string, string>>(row.secrets) : {});

/** For pages. Secrets are reduced to "is one stored?" before anything leaves the server. */
export async function listAccounts(userId: string) {
  const rows = await db.select().from(integrationAccounts).where(eq(integrationAccounts.userId, userId));
  return rows.map(({ secrets, ...r }) => ({ ...r, hasSecrets: !!secrets }));
}

/** Tests first and saves only if it works. Blank secret fields keep what was stored before. */
export async function connect(userId: string, provider: string, config: Record<string, unknown>, given: Record<string, string>) {
  const existing = await getAccount(userId, provider);
  const secrets = { ...(existing ? secretsOf(existing) : {}), ...Object.fromEntries(Object.entries(given).filter(([, v]) => v)) };
  let message = "Saved.";
  try {
    if (PROVIDERS[provider]) {
      const result = await PROVIDERS[provider].test({ config, secrets });
      message = result.message;
      config = result.config ?? config;
    } else if (provider === "igdb") {
      if (!secrets.clientId || !secrets.clientSecret) throw new UserError("Enter both the client ID and the client secret.");
      message = await igdb.test(secrets as IgdbCredentials);
    }
  } catch (e) {
    if (e instanceof CredentialError || e instanceof PrivacyError || e instanceof HttpError) throw new UserError(e.message);
    throw e;
  }
  await db.insert(integrationAccounts).values({ userId, provider, config, secrets: encryptJson(secrets), status: PROVIDERS[provider] ? "never_synced" : "ok", enabled: true })
    .onConflictDoUpdate({ target: [integrationAccounts.userId, integrationAccounts.provider], set: { config, secrets: encryptJson(secrets), enabled: true, lastError: null, status: PROVIDERS[provider] ? "never_synced" : "ok" } });
  if (provider === "igdb") {
    // Everything checked without IGDB is worth another look.
    await db.update(games).set({ metadataCheckedAt: null }).where(and(eq(games.userId, userId), isNull(games.igdbId)));
    await enqueue("enrich_metadata", { userId }, { uniqueKey: `enrich:${userId}` });
  }
  return message;
}
/** Forgets the credentials. Games, playtime and history already imported stay. */
export const disconnect = (userId: string, provider: string) => db.delete(integrationAccounts).where(and(eq(integrationAccounts.userId, userId), eq(integrationAccounts.provider, provider)));

/* ───────── Synchronisation ───────── */

export async function requestSync(userId: string, provider: string, trigger: "manual" | "scheduled", kind: "library" | "progress" = "library") {
  const [live] = await db.select().from(syncRuns).where(and(eq(syncRuns.userId, userId), eq(syncRuns.provider, provider), inArray(syncRuns.status, ["queued", "running"]))).limit(1);
  if (live) return live.id;
  const [run] = await db.insert(syncRuns).values({ userId, provider, kind, trigger }).returning();
  const job = await enqueue(kind === "library" ? "sync_library" : "sync_progress", { userId, provider, runId: run.id }, { uniqueKey: `sync:${userId}:${provider}` });
  if (!job) { await db.delete(syncRuns).where(eq(syncRuns.id, run.id)); return null; }
  return run.id;
}
const updateRun = (id: string, values: Partial<typeof syncRuns.$inferInsert>) => db.update(syncRuns).set(values).where(eq(syncRuns.id, id));
export const listRuns = (userId: string, limit = 30) => db.select().from(syncRuns).where(eq(syncRuns.userId, userId)).orderBy(desc(syncRuns.createdAt)).limit(limit);

/** Turns a failure into a retry decision, and tells the user once a day at most. */
async function recordFailure(userId: string, provider: string, runId: string, error: unknown, lastAttempt: boolean): Promise<never> {
  const auth = error instanceof CredentialError || error instanceof PrivacyError;
  const message = auth || error instanceof HttpError || error instanceof UserError ? (error as Error).message : "An unexpected error occurred. The server log has the details.";
  const final = auth || lastAttempt || (error instanceof HttpError && !error.transient);
  await updateRun(runId, final ? { status: "failed", message, finishedAt: new Date() } : { status: "queued", message: `${message} It will be tried again shortly.` });
  await db.update(integrationAccounts).set({ status: auth ? "auth_error" : "error", lastError: message }).where(and(eq(integrationAccounts.userId, userId), eq(integrationAccounts.provider, provider)));
  if (final) {
    const { timezone } = await getPrefs(userId);
    await notify(userId, { type: "sync_failed", key: `sync:${provider}:${dayKey(now(), timezone)}`, title: `${PROVIDER_LABEL[provider]} could not be synced`, body: message, url: "/settings/integrations" });
  }
  throw error;
}

export async function runLibrarySync(userId: string, provider: string, runId: string, lastAttempt: boolean, progressOnly = false) {
  const account = await getAccount(userId, provider);
  const adapter = PROVIDERS[provider];
  if (!account || !adapter) { await updateRun(runId, { status: "failed", message: "The connection was removed.", finishedAt: new Date() }); return; }
  try {
    await updateRun(runId, { status: "running", startedAt: new Date(), message: `Asking ${PROVIDER_LABEL[provider]} for your games` });
    const ctx = { config: account.config, secrets: secretsOf(account) };
    const { items, warnings } = await adapter.fetchLibrary(ctx, (n, total) => updateRun(runId, { processed: n, total }));
    const owned = await db.$count(gameOwnership, and(eq(gameOwnership.userId, userId), eq(gameOwnership.storefront, provider as Storefront), eq(gameOwnership.status, "owned")));
    if (!items.length && owned > 0) throw new HttpError(`${PROVIDER_LABEL[provider]} returned an empty library, although ${owned} games were there before. Nothing was changed.`, 422);
    await updateRun(runId, { processed: 0, total: items.length, message: "Updating your library" });
    const result = await importItems(userId, provider as Storefront, items, { complete: !progressOnly, onProgress: (processed) => updateRun(runId, { processed }) });
    if (adapter.fetchAchievements) {
      await updateRun(runId, { message: "Checking achievements" });
      const problem = await syncAchievements(userId, provider as Storefront, adapter, ctx, progressOnly ? 25 : 150);
      if (problem) warnings.push(problem);
    }
    await updateRun(runId, { status: warnings.length ? "partial" : "succeeded", added: result.added, updated: result.updated, removed: result.removed, processed: items.length, message: warnings.join(" ") || null, finishedAt: new Date() });
    await db.update(integrationAccounts).set({ status: "ok", lastError: null, lastProgressSyncAt: now(), ...(progressOnly ? {} : { lastSyncAt: now() }) }).where(eq(integrationAccounts.id, account.id));
    if (result.added) {
      await enqueue("enrich_metadata", { userId }, { uniqueKey: `enrich:${userId}` });
      await enqueue("find_duplicates", { userId }, { uniqueKey: `duplicates:${userId}` });
    }
  } catch (error) {
    await recordFailure(userId, provider, runId, error, lastAttempt);
  }
}

/** Games being played first, then recently played, then the rest a batch at a time. */
async function syncAchievements(userId: string, storefront: Storefront, adapter: LibraryProvider, ctx: { config: Record<string, unknown>; secrets: Record<string, string> }, limit: number) {
  const live = sql`exists (select 1 from ${playthroughs} p where p.game_id = ${gameOwnership.gameId} and p.status in ('playing','paused'))`;
  const rows = await db.select().from(gameOwnership).where(and(
    eq(gameOwnership.userId, userId), eq(gameOwnership.storefront, storefront), eq(gameOwnership.status, "owned"), sql`${gameOwnership.hasAchievements} is not false`,
    or(live, and(sql`${gameOwnership.playtimeMinutes} > 0`, or(isNull(gameOwnership.achievementsSyncedAt), sql`${gameOwnership.lastPlayedAt} > ${gameOwnership.achievementsSyncedAt} - interval '1 day'`))),
  )).orderBy(sql`${live} desc`, sql`${gameOwnership.lastPlayedAt} desc nulls last`, asc(gameOwnership.externalId)).limit(limit);
  let failures = 0;
  for (const own of rows) {
    try {
      await storeAchievements(own, await adapter.fetchAchievements!(ctx, own.externalId));
    } catch (e) {
      if (e instanceof PrivacyError || e instanceof CredentialError) return e.message;
      if (e instanceof HttpError && e.status === 429) return "The achievement check stopped early because the rate limit was reached. It will continue at the next sync.";
      log.warn("Achievements could not be read", { game: own.externalId, error: (e as Error).message });
      if (++failures >= 5) return "Achievements could not be read for several games. They will be tried again at the next sync.";
    }
  }
  return null;
}

export async function requestImport(userId: string, storefront: Storefront, items: LibraryItem[], complete: boolean) {
  const [run] = await db.insert(syncRuns).values({ userId, provider: storefront, kind: "library", trigger: "import", total: items.length }).returning();
  await enqueue("import_library", { userId, storefront, runId: run.id, complete, items }, { maxAttempts: 2 });
  return run.id;
}
export async function runImport(p: { userId: string; storefront: Storefront; runId: string; complete: boolean; items: LibraryItem[] }) {
  try {
    await updateRun(p.runId, { status: "running", startedAt: new Date(), message: "Adding games" });
    const items = p.items.map((i) => ({ ...i, lastPlayedAt: i.lastPlayedAt ? new Date(i.lastPlayedAt) : null }));
    const r = await importItems(p.userId, p.storefront, items, { complete: p.complete, onProgress: (processed) => updateRun(p.runId, { processed }) });
    await updateRun(p.runId, { status: "succeeded", added: r.added, updated: r.updated, removed: r.removed, processed: items.length, message: null, finishedAt: new Date() });
    await enqueue("enrich_metadata", { userId: p.userId }, { uniqueKey: `enrich:${p.userId}` });
    await enqueue("find_duplicates", { userId: p.userId }, { uniqueKey: `duplicates:${p.userId}` });
  } catch (error) {
    await updateRun(p.runId, { status: "failed", message: "The import stopped because of an unexpected error. The server log has the details.", finishedAt: new Date() });
    throw error;
  }
}

/* ───────── Metadata ───────── */

export async function igdbCredentials(userId: string): Promise<IgdbCredentials | null> {
  const row = await getAccount(userId, "igdb");
  return row?.enabled ? (secretsOf(row) as IgdbCredentials) : null;
}

/** Records the match, joining two entries only when IGDB says they are the same game. */
async function applyIgdb(userId: string, gameId: string, data: GameMetadata) {
  const [twin] = await db.select({ id: games.id }).from(games).where(and(eq(games.userId, userId), eq(games.igdbId, data.igdbId!), isNull(games.deletedAt), sql`${games.id} <> ${gameId}`));
  await saveMetadata(gameId, "igdb", data);
  if (twin) {
    if (await wereSeparated(twin.id, gameId)) return void (await resolveMetadata(gameId));
    await db.transaction((tx) => mergeInto(tx, userId, twin.id, gameId));
    return;
  }
  await db.update(games).set({ igdbId: data.igdbId }).where(eq(games.id, gameId));
  await resolveMetadata(gameId);
}

/** One batch. Returns true while there is more to do, so a large library is enriched in short, resumable steps. */
export async function enrichBatch(userId: string, size = 40): Promise<boolean> {
  const batch = await gamesNeedingMetadata(userId, size);
  if (!batch.length) return false;
  const credentials = await igdbCredentials(userId);
  const own = await db.select().from(gameOwnership).where(inArray(gameOwnership.gameId, batch.map((g) => g.id)));
  if (credentials) {
    try {
      const matched = new Map<string, number>(batch.filter((g) => g.igdbId).map((g) => [g.id, g.igdbId!]));
      for (const store of ["steam", "gog", "epic"] as const) {
        const list = own.filter((o) => o.storefront === store && !matched.has(o.gameId));
        const found = await igdb.byExternalIds(credentials, store, list.map((o) => o.externalId));
        for (const o of list) { const hit = found.get(o.externalId); if (hit) matched.set(o.gameId, hit); }
      }
      const data = await igdb.games(credentials, [...new Set(matched.values())]);
      for (const g of batch) {
        let meta = data.get(matched.get(g.id) ?? -1);
        if (!meta && g.kind === "game") {
          const hit = confidentMatch(await igdb.search(credentials, g.title), g.title, own.find((o) => o.gameId === g.id)?.platform ?? null, g.releaseYear);
          if (hit) meta = (await igdb.games(credentials, [hit.id])).get(hit.id) ?? mapIgdbGame(hit);
        }
        if (meta) await applyIgdb(userId, g.id, meta);
      }
    } catch (e) {
      if (!(e instanceof CredentialError)) throw e;
      await db.update(integrationAccounts).set({ status: "auth_error", lastError: e.message }).where(and(eq(integrationAccounts.userId, userId), eq(integrationAccounts.provider, "igdb")));
    }
  }
  for (const g of batch) {
    const app = own.find((o) => o.gameId === g.id && o.storefront === "steam");
    if (app) {
      try {
        const meta = await steam.fetchStoreMetadata(app.externalId);
        if (meta) { await saveMetadata(app.gameId, "steam", meta); await resolveMetadata(app.gameId); }
      } catch (e) {
        if (e instanceof HttpError && e.status === 429) throw e;
        log.warn("Steam store details could not be read", { app: app.externalId, error: (e as Error).message });
      }
    }
    await db.update(games).set({ metadataCheckedAt: now() }).where(eq(games.id, g.id));
  }
  return batch.length === size;
}

export async function searchIgdb(userId: string, title: string) {
  const c = await igdbCredentials(userId);
  if (!c) throw new UserError("Connect IGDB in Settings to look up metadata.");
  try { return (await igdb.search(c, title)).map((g) => mapIgdbGame(g)); } catch (e) {
    if (e instanceof CredentialError || e instanceof HttpError) throw new UserError(e.message);
    throw e;
  }
}
/** The user picked the right IGDB entry by hand. */
export async function linkIgdb(userId: string, gameId: string, igdbId: number) {
  const c = await igdbCredentials(userId);
  if (!c) throw new UserError("Connect IGDB in Settings first.");
  const [g] = await db.select({ id: games.id }).from(games).where(and(eq(games.id, gameId), eq(games.userId, userId)));
  const [twin] = await db.select({ title: games.title }).from(games).where(and(eq(games.userId, userId), eq(games.igdbId, igdbId), isNull(games.deletedAt), sql`${games.id} <> ${gameId}`));
  if (!g) throw new UserError("That game is not in your library.");
  if (twin) throw new UserError(`${twin.title} is already linked to that entry. Merge the two games instead.`);
  const meta = (await igdb.games(c, [igdbId]).catch((e) => { throw e instanceof HttpError || e instanceof CredentialError ? new UserError(e.message) : e; })).get(igdbId);
  if (!meta) throw new UserError("IGDB no longer has that entry.");
  await applyIgdb(userId, gameId, meta);
}
