import { randomInt } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { pairedDevices, pairingCodes, screenshots } from "@/db/schema";
import { randomToken, sha256 } from "@/lib/crypto";
import { UserError } from "@/lib/errors";

/** The only thing a companion token can do. It cannot read the journal, the library or any settings. */
export const DEVICE_SCOPES = ["screenshots:write"];
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function createPairingCode(userId: string) {
  const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  await db.delete(pairingCodes).where(lt(pairingCodes.expiresAt, new Date()));
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  await db.insert(pairingCodes).values({ codeHash: sha256(code), userId, expiresAt });
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt };
}
export async function redeemPairingCode(code: string, name: string) {
  const [row] = await db.delete(pairingCodes).where(and(eq(pairingCodes.codeHash, sha256(code.toUpperCase().replace(/[^A-Z0-9]/g, ""))), gt(pairingCodes.expiresAt, new Date()))).returning();
  if (!row) throw new UserError("That pairing code is wrong or has expired. Create a new one in Gamebound.");
  const token = `gbd_${randomToken()}`;
  const [device] = await db.insert(pairedDevices).values({ userId: row.userId, name: name.trim().slice(0, 80) || "Windows PC", tokenHash: sha256(token), scopes: DEVICE_SCOPES }).returning({ id: pairedDevices.id, name: pairedDevices.name });
  return { token, device };
}
export async function deviceFromRequest(request: Request, scope: string) {
  const token = /^Bearer (gbd_[\w-]{20,})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const [device] = await db.update(pairedDevices).set({ lastSeenAt: new Date() }).where(and(eq(pairedDevices.tokenHash, sha256(token)), isNull(pairedDevices.revokedAt))).returning();
  return device?.scopes.includes(scope) ? device : null;
}
export const listDevices = (userId: string) => db.select({ id: pairedDevices.id, name: pairedDevices.name, createdAt: pairedDevices.createdAt, lastSeenAt: pairedDevices.lastSeenAt }).from(pairedDevices).where(and(eq(pairedDevices.userId, userId), isNull(pairedDevices.revokedAt))).orderBy(desc(pairedDevices.createdAt));
export const revokeDevice = (userId: string, id: string) => db.update(pairedDevices).set({ revokedAt: new Date() }).where(and(eq(pairedDevices.id, id), eq(pairedDevices.userId, userId)));

/** Lets the companion skip pictures the server already has without uploading them. */
export const knownHashes = async (userId: string, hashes: string[]) => (hashes.length ? (await db.select({ h: screenshots.hash }).from(screenshots).where(and(eq(screenshots.userId, userId), inArray(screenshots.hash, hashes)))).map((r) => r.h) : []);
