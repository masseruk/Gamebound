import "server-only";
import type { Account } from "@/components/connections";
import { formatDate } from "@/lib/time";
import { listAccounts } from "@/modules/integrations/service";

/** Connected services as pages may show them: never with a secret, only whether one is stored. */
export async function accountsFor(userId: string, tz: string): Promise<Record<string, NonNullable<Account>>> {
  return Object.fromEntries((await listAccounts(userId)).map((a) => [a.provider, { provider: a.provider, enabled: a.enabled, status: a.status, config: a.config, hasSecrets: a.hasSecrets, lastSync: a.lastSyncAt && formatDate(a.lastSyncAt, tz, "d LLL, HH:mm"), lastError: a.lastError }]));
}
