import type { LibraryItem } from "@/modules/library/importer";

export type ProviderContext<C = Record<string, unknown>, S = Record<string, string>> = { config: C; secrets: S };
export type AchievementData = { apiName: string; name: string; description: string | null; iconUrl: string | null; iconLockedUrl: string | null; hidden: boolean; globalPercent: number | null; unlocked: boolean; unlockedAt: Date | null };

/** A source of owned games. Swapping one out means writing another of these; nothing else changes. */
export interface LibraryProvider<C = Record<string, unknown>, S = Record<string, string>> {
  id: "steam" | "romm";
  /** Confirms the connection and returns a sentence describing what was found. May tidy the configuration. */
  test(ctx: ProviderContext<C, S>): Promise<{ message: string; config?: C }>;
  fetchLibrary(ctx: ProviderContext<C, S>, onProgress?: (n: number, total: number | null) => Promise<unknown>): Promise<{ items: LibraryItem[]; warnings: string[] }>;
  /** Null when the game has no achievements. */
  fetchAchievements?(ctx: ProviderContext<C, S>, externalId: string): Promise<AchievementData[] | null>;
}

/** The provider refused our credentials. Retrying will not help until the user changes them. */
export class CredentialError extends Error {
  constructor(message: string) { super(message); this.name = "CredentialError"; }
}
/** Reached the provider, but the user's privacy settings hide what was asked for. */
export class PrivacyError extends Error {
  constructor(message: string) { super(message); this.name = "PrivacyError"; }
}
