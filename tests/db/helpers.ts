import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { setClock } from "@/lib/clock";
import { createFirstUser } from "@/modules/auth/service";
import { ensureMonth } from "@/modules/challenge/service";
import { importItems, type LibraryItem } from "@/modules/library/importer";
import type { Storefront } from "@/db/schema";
import { getPrefs } from "@/modules/settings/service";
import type { GameMetadata } from "@/modules/metadata/types";

let n = 0;
/** Each test has its own user, so tests in one file never see each other's data. */
export async function newUser(at = "2027-03-10T12:00:00Z", timezone = "Europe/London") {
  setClock(at);
  n++;
  const existing = await db.select().from(users);
  let user;
  if (!existing.length) user = await createFirstUser({ username: "meg", password: "correct horse battery", displayName: "Meg", timezone });
  else {
    // The first-user rule is what production wants; later test users are added underneath it.
    const [row] = await db.insert(users).values({ username: `meg${n}`, passwordHash: "x", displayName: "Meg", setupCompletedAt: new Date(at) }).returning();
    const { coinAccounts, coinTransactions } = await import("@/db/schema");
    const { setTimezone } = await import("@/modules/settings/service");
    await setTimezone(row.id, timezone);
    await db.insert(coinAccounts).values({ userId: row.id, balance: 2 });
    await db.insert(coinTransactions).values({ userId: row.id, type: "opening_balance", amount: 2, balanceBefore: 0, balanceAfter: 2, idempotencyKey: "opening" });
    user = row;
  }
  await db.update(users).set({ setupCompletedAt: new Date(at) }).where(eq(users.id, user.id));
  await ensureMonth(user.id);
  return user.id;
}
export const item = (title: string, extra: Partial<LibraryItem> = {}, metadata: GameMetadata = {}): LibraryItem => ({
  externalId: title.toLowerCase().replace(/\W+/g, "-"), title, platform: "PC", playtimeMinutes: 0, metadata: { singlePlayer: true, multiplayer: false, ...metadata }, ...extra,
});
export const add = (userId: string, items: LibraryItem[], store: Storefront = "steam", complete = false) => importItems(userId, store, items, { complete });
/** Unrelated titles, so that duplicate matching leaves them alone. */
const WORDS = ["Amber", "Basalt", "Cinder", "Drift", "Ember", "Fathom", "Glade", "Harbour", "Inkwell", "Juniper", "Kestrel", "Lantern", "Marrow", "Nimbus", "Obsidian", "Pilgrim", "Quarry", "Rookery", "Saffron", "Thistle"];
export const unplayed = (count: number, metadata: GameMetadata = {}) => WORDS.slice(0, count).map((w) => item(w, {}, metadata));
export const prefs = getPrefs;
