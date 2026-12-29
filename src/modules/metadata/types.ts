import type { GAME_KINDS } from "@/db/schema";

/** What every metadata source is reduced to. Anything a source does not know is left out. */
export type GameMetadata = Partial<{
  title: string;
  kind: (typeof GAME_KINDS)[number];
  description: string;
  releaseDate: string;
  releaseYear: number;
  developers: string[];
  publishers: string[];
  genres: string[];
  themes: string[];
  modes: string[];
  platforms: string[];
  franchises: string[];
  countries: string[];
  singlePlayer: boolean;
  multiplayer: boolean;
  ttbMain: number;
  ttbExtra: number;
  ttbComplete: number;
  /** One or more addresses, one per line, tried in order. */
  coverUrl: string;
  bannerUrl: string;
  igdbId: number;
}>;

export const METADATA_FIELDS = [
  "title", "kind", "description", "releaseDate", "developers", "publishers", "genres", "themes", "modes", "platforms", "franchises", "countries",
  "singlePlayer", "multiplayer", "ttbMain", "ttbExtra", "ttbComplete", "coverUrl", "bannerUrl",
] as const;
export type MetadataField = (typeof METADATA_FIELDS)[number];
