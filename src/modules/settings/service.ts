import { eq } from "drizzle-orm";
import { db, type Q } from "@/db";
import { userPreferences } from "@/db/schema";
import { defaultSettings, settingsSchema, type Settings } from "./schema";

export type Prefs = { timezone: string; settings: Settings };

export async function getPrefs(userId: string, q: Q = db): Promise<Prefs> {
  const [row] = await q.select().from(userPreferences).where(eq(userPreferences.userId, userId));
  if (!row) return { timezone: "Europe/London", settings: defaultSettings() };
  const parsed = settingsSchema.safeParse(row.settings);
  return { timezone: row.timezone, settings: parsed.success ? parsed.data : defaultSettings() };
}

/** Replaces whole sections, leaving the others as they were. */
export async function updateSettings(userId: string, patch: Partial<Settings>, q: Q = db) {
  const { settings } = await getPrefs(userId, q);
  const next = settingsSchema.parse({ ...settings, ...patch });
  if (next.economy.startingBalance > next.economy.maxBalance) next.economy.startingBalance = next.economy.maxBalance;
  await q.insert(userPreferences).values({ userId, settings: next })
    .onConflictDoUpdate({ target: userPreferences.userId, set: { settings: next, updatedAt: new Date() } });
  return next;
}

export async function setTimezone(userId: string, timezone: string, q: Q = db) {
  await q.insert(userPreferences).values({ userId, timezone, settings: defaultSettings() })
    .onConflictDoUpdate({ target: userPreferences.userId, set: { timezone, updatedAt: new Date() } });
}
