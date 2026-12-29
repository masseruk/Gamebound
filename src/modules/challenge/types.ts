import { z } from "zod";
import { STOREFRONT_KEYS } from "@/lib/labels";

const list = z.array(z.string().trim().min(1).max(200)).max(200).default([]);
const optionalInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable().default(null);

/** Shared by the selection screen, selection presets and monthly themes. All empty means "anything". */
export const selectionFiltersSchema = z.object({
  platforms: list,
  storefronts: z.array(z.enum(STOREFRONT_KEYS)).default([]),
  genres: list,
  excludedGenres: list,
  themes: list,
  developers: list,
  franchises: list,
  countries: list,
  yearFrom: optionalInt(1950, 2100),
  yearTo: optionalInt(1950, 2100),
  /** The year the user was born, read from settings when the filter is applied. */
  birthYear: z.boolean().default(false),
  /** Minutes, compared with the main-story estimate. */
  lengthMin: optionalInt(0, 600_000),
  lengthMax: optionalInt(0, 600_000),
  includeUnknownLength: z.boolean().default(true),
  mode: z.enum(["any", "single_only", "with_multiplayer"]).default("any"),
  collections: list,
  excludedCollections: list,
  tags: list,
});
export type SelectionFilters = z.infer<typeof selectionFiltersSchema>;
export const emptyFilters = (): SelectionFilters => selectionFiltersSchema.parse({});

export type ThemeSnapshot = { id: string; name: string; description: string | null; filters: SelectionFilters };

export type ShortCandidate = {
  title: string;
  releaseYear: number | null;
  platforms: string[];
  genres: string[];
  ttbMain: number | null;
  description: string | null;
};

/** What was known about the game when it was chosen. */
export type EligibilitySnapshot = {
  checkedAt: string;
  playHistory: string;
  playHistorySource: string;
  ownership: { storefront: string; platform: string; playtimeMinutes: number | null }[];
  includeUnknownHistory: boolean;
};

export type ProgressBaseline = {
  capturedAt: string;
  importedMinutes: number | null;
  achievementsUnlocked: number | null;
  achievementsTotal: number | null;
};
