import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { plural } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/time";
import { getBalance, getLedger } from "@/modules/coins/service";

export const metadata: Metadata = { title: "Coins" };
export default async function Coins() {
  const user = await requireUser(), [balance, ledger] = await Promise.all([getBalance(user.id), getLedger(user.id)]), e = user.settings.economy;
  return <><PageHeader title={plural(balance, "coin")} intro={`Finishing a Game of the Month earns ${plural(e.completionReward, "coin")}. Abandoning one for a replacement costs ${e.abandonCost}. You can hold up to ${e.maxBalance}. Ordinary games earn nothing, and coins cannot be bought.`} />
    <div className="overflow-x-auto"><table className="w-full max-w-3xl text-left"><thead className="hint border-b"><tr><th className="py-2 pr-4 font-normal">When</th><th className="py-2 pr-4 font-normal">What happened</th><th className="py-2 pr-4 text-right font-normal">Change</th><th className="py-2 text-right font-normal">Balance</th></tr></thead>
      <tbody className="divide-y">{ledger.map((t) => <tr key={t.id}><td className="py-3 pr-4 whitespace-nowrap text-muted">{formatDate(t.createdAt, user.tz, "d LLL yyyy")}</td><td className="py-3 pr-4">{t.gameId ? <Link href={`/games/${t.gameId}`} className="hover:text-accent">{t.reason}</Link> : t.reason}</td><td className="py-3 pr-4 text-right font-semibold tabular-nums">{t.amount > 0 ? "+" : t.amount < 0 ? "−" : ""}{Math.abs(t.amount)}</td><td className="py-3 text-right tabular-nums">{t.balanceAfter}</td></tr>)}</tbody></table></div></>;
}
