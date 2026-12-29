import { and, desc, eq } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { coinAccounts, coinTransactions, games } from "@/db/schema";
import { now } from "@/lib/clock";
import { UserError } from "@/lib/errors";

export async function getBalance(userId: string) {
  const [row] = await db.select().from(coinAccounts).where(eq(coinAccounts.userId, userId));
  return row?.balance ?? 0;
}

type Entry = {
  type: "completion_reward" | "abandonment"; amount: number; idempotencyKey: string;
  challengeId: string; attemptId: string; gameId: string; reason: string; maxBalance?: number;
};

/**
 * Moves the balance and writes the ledger inside the caller's transaction. The account row is locked first,
 * so two requests can never both spend the same coins, and a repeated key does nothing the second time.
 */
export async function postCoins(tx: Tx, userId: string, entry: Entry): Promise<{ amount: number; balance: number; repeated: boolean }> {
  const [account] = await tx.select().from(coinAccounts).where(eq(coinAccounts.userId, userId)).for("update");
  if (!account) throw new Error("Coin account is missing.");
  const { maxBalance, amount: requested, ...rest } = entry;
  const amount = requested > 0 && maxBalance !== undefined ? Math.max(0, Math.min(requested, maxBalance - account.balance)) : requested;
  const after = account.balance + amount;
  if (after < 0) throw new UserError(`You need ${-amount} coins and have ${account.balance}.`, "insufficient_coins");
  const inserted = await tx.insert(coinTransactions).values({
    ...rest, userId, amount, createdAt: now(), balanceBefore: account.balance, balanceAfter: after,
    reason: amount < requested ? `${entry.reason} (balance is at its maximum)` : entry.reason,
  }).onConflictDoNothing().returning({ id: coinTransactions.id });
  if (!inserted.length) return { amount: 0, balance: account.balance, repeated: true };
  await tx.update(coinAccounts).set({ balance: after }).where(eq(coinAccounts.userId, userId));
  return { amount, balance: after, repeated: false };
}

export const getLedger = (userId: string) =>
  db.select({
    id: coinTransactions.id, type: coinTransactions.type, amount: coinTransactions.amount, balanceBefore: coinTransactions.balanceBefore, balanceAfter: coinTransactions.balanceAfter,
    reason: coinTransactions.reason, createdAt: coinTransactions.createdAt, gameId: coinTransactions.gameId, gameTitle: games.title,
  }).from(coinTransactions).leftJoin(games, eq(games.id, coinTransactions.gameId)).where(eq(coinTransactions.userId, userId)).orderBy(desc(coinTransactions.createdAt)).limit(200);

export const coinsEarned = async (attemptId: string) => (await db.select({ n: coinTransactions.amount }).from(coinTransactions).where(and(eq(coinTransactions.attemptId, attemptId), eq(coinTransactions.type, "completion_reward"))))[0]?.n ?? 0;
