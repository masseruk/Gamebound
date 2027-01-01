import { sql, type SQL } from "drizzle-orm";
import {
  bigint, boolean, check, customType, date, index, integer, jsonb, numeric, pgTable, primaryKey, real, text,
  timestamp, uniqueIndex, uuid, type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { SelectionFilters, ShortCandidate, EligibilitySnapshot, ThemeSnapshot, ProgressBaseline } from "@/modules/challenge/types";
import type { RichDoc } from "@/modules/journal/doc";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
const id = () => uuid("id").primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();
const updatedAt = () => at("updated_at").notNull().defaultNow().$onUpdate(() => new Date());
const userId = () => uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" });
const strings = (name: string) => text(name).array().notNull().default(sql`'{}'::text[]`);
const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(", "))})`;

/* ───────────────────────── Users & settings ───────────────────────── */

export const users = pgTable("users", {
  id: id(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  isAdmin: boolean("is_admin").notNull().default(false),
  setupCompletedAt: at("setup_completed_at"),
  setupStep: integer("setup_step").notNull().default(1),
  createdAt: createdAt(),
});

export const authSessions = pgTable("auth_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: userId(),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
  lastSeenAt: at("last_seen_at").notNull().defaultNow(),
  expiresAt: at("expires_at").notNull(),
}, (t) => [index().on(t.userId)]);

/** Fixed-window counters for login and pairing endpoints. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: at("window_start").notNull().defaultNow(),
});

/** One row per user. `settings` is validated by modules/settings/schema.ts, which also supplies defaults. */
export const userPreferences = pgTable("user_preferences", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  timezone: text("timezone").notNull().default("Europe/London"),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: updatedAt(),
});

/* ───────────────────────── Library ───────────────────────── */

export const GAME_KINDS = ["game", "dlc", "demo", "soundtrack", "application", "server", "test", "other"] as const;
export const GAME_STATUSES = ["unplayed", "playing", "paused", "completed", "fully_completed", "abandoned", "replaying", "unknown"] as const;
export const PLAY_HISTORY = ["unplayed", "played", "unknown"] as const;
export const STOREFRONTS = ["steam", "epic", "gog", "romm", "manual"] as const;

export const games = pgTable("games", {
  id: id(),
  userId: userId(),
  title: text("title").notNull(),
  sortTitle: text("sort_title").notNull(),
  normalizedTitle: text("normalized_title").notNull(),
  kind: text("kind", { enum: GAME_KINDS }).notNull().default("game"),
  /* Effective metadata: provider data (game_metadata) with user overrides (game_overrides) applied on top. */
  description: text("description"),
  releaseDate: date("release_date"),
  releaseYear: integer("release_year"),
  developers: strings("developers"),
  publishers: strings("publishers"),
  genres: strings("genres"),
  themes: strings("themes"),
  modes: strings("modes"),
  platforms: strings("platforms"),
  franchises: strings("franchises"),
  countries: strings("countries"),
  singlePlayer: boolean("single_player"),
  multiplayer: boolean("multiplayer"),
  ttbMain: integer("ttb_main"),
  ttbExtra: integer("ttb_extra"),
  ttbComplete: integer("ttb_complete"),
  /** What "length" means everywhere: the main story, or the usual time with some extras where only that is known. */
  typicalLength: integer("typical_length").generatedAlwaysAs((): SQL => sql`coalesce(${games.ttbMain}, ${games.ttbExtra})`),
  coverUrl: text("cover_url"),
  bannerUrl: text("banner_url"),
  accent: text("accent"),
  igdbId: integer("igdb_id"),
  metadataCheckedAt: at("metadata_checked_at"),
  /* The user's own relationship with the game */
  status: text("status", { enum: GAME_STATUSES }).notNull().default("unknown"),
  playHistory: text("play_history", { enum: PLAY_HISTORY }).notNull().default("unknown"),
  /** 'auto' may be raised by a sync; 'manual' is the user's word and a sync never changes it. */
  playHistorySource: text("play_history_source", { enum: ["auto", "manual"] }).notNull().default("auto"),
  challengeExcluded: boolean("challenge_excluded").notNull().default(false),
  hideMemories: boolean("hide_memories").notNull().default(false),
  notes: text("notes"),
  preferredOwnershipId: uuid("preferred_ownership_id"),
  search: tsvector("search").generatedAlwaysAs(
    (): SQL => sql`to_tsvector('simple', coalesce(${games.title}, ''))`,
  ),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: at("deleted_at"),
}, (t) => [
  index().on(t.userId, t.sortTitle),
  index().on(t.userId, t.normalizedTitle),
  index().on(t.userId, t.status),
  index().on(t.userId, t.playHistory),
  index().on(t.userId, t.releaseYear),
  index().on(t.userId, t.createdAt),
  index("games_genres_gin").using("gin", t.genres),
  index("games_developers_gin").using("gin", t.developers),
  index("games_search_gin").using("gin", t.search),
  uniqueIndex("games_user_igdb").on(t.userId, t.igdbId).where(sql`${t.igdbId} is not null and ${t.deletedAt} is null`),
]);

/** Raw normalised metadata as each provider returned it. Never edited by hand. */
export const gameMetadata = pgTable("game_metadata", {
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  fetchedAt: at("fetched_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.gameId, t.provider] })]);

/** A user's correction to one field. A row here locks that field against synchronisation. */
export const gameOverrides = pgTable("game_overrides", {
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  field: text("field").notNull(),
  value: jsonb("value"),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.gameId, t.field] })]);

export const gameOwnership = pgTable("game_ownership", {
  id: id(),
  userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  storefront: text("storefront", { enum: STOREFRONTS }).notNull(),
  externalId: text("external_id").notNull(),
  title: text("title").notNull(),
  platform: text("platform").notNull().default("PC"),
  region: text("region"),
  revision: text("revision"),
  status: text("status", { enum: ["owned", "removed"] }).notNull().default("owned"),
  /** Imported exactly as reported. Null means the provider gave no figure, which is not the same as zero. */
  playtimeMinutes: integer("playtime_minutes"),
  recentMinutes: integer("recent_minutes"),
  lastPlayedAt: at("last_played_at"),
  hasAchievements: boolean("has_achievements"),
  achievementsSyncedAt: at("achievements_synced_at"),
  raw: jsonb("raw").$type<Record<string, unknown>>(),
  firstSeenAt: at("first_seen_at").notNull().defaultNow(),
  lastSeenAt: at("last_seen_at").notNull().defaultNow(),
  removedAt: at("removed_at"),
}, (t) => [
  uniqueIndex("ownership_external").on(t.userId, t.storefront, t.externalId),
  index().on(t.gameId),
  index().on(t.userId, t.storefront, t.status),
  index().on(t.userId, t.platform),
]);

export const duplicateSuggestions = pgTable("duplicate_suggestions", {
  id: id(),
  userId: userId(),
  gameA: uuid("game_a").notNull().references(() => games.id, { onDelete: "cascade" }),
  gameB: uuid("game_b").notNull().references(() => games.id, { onDelete: "cascade" }),
  score: real("score").notNull(),
  reason: text("reason").notNull(),
  status: text("status", { enum: ["pending", "dismissed"] }).notNull().default("pending"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("duplicate_pair").on(t.gameA, t.gameB), index().on(t.userId, t.status)]);

export const tags = pgTable("tags", {
  id: id(), userId: userId(), name: text("name").notNull(), createdAt: createdAt(),
}, (t) => [uniqueIndex("tag_name").on(t.userId, sql`lower(${t.name})`)]);

export const gameTags = pgTable("game_tags", {
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  tagId: uuid("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.gameId, t.tagId] }), index().on(t.tagId)]);

/** Genres the user made up. The ones from IGDB and the shops are only names in game_metadata. */
export const ownGenres = pgTable("own_genres", {
  id: id(), userId: userId(), name: text("name").notNull(), createdAt: createdAt(),
}, (t) => [uniqueIndex("own_genre_name").on(t.userId, sql`lower(${t.name})`)]);

export const gameOwnGenres = pgTable("game_own_genres", {
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  genreId: uuid("genre_id").notNull().references(() => ownGenres.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.gameId, t.genreId] }), index().on(t.genreId)]);

export const collections = pgTable("collections", {
  id: id(), userId: userId(), name: text("name").notNull(), description: text("description"), createdAt: createdAt(),
}, (t) => [uniqueIndex("collection_name").on(t.userId, sql`lower(${t.name})`)]);

export const collectionGames = pgTable("collection_games", {
  collectionId: uuid("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  addedAt: at("added_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.collectionId, t.gameId] }), index().on(t.gameId)]);

export const filterPresets = pgTable("filter_presets", {
  id: id(), userId: userId(),
  scope: text("scope", { enum: ["library", "selection"] }).notNull(),
  name: text("name").notNull(),
  filters: jsonb("filters").$type<Record<string, unknown>>().notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("preset_name").on(t.userId, t.scope, sql`lower(${t.name})`)]);

/* ───────────────────────── Integrations & jobs ───────────────────────── */

export const integrationAccounts = pgTable("integration_accounts", {
  id: id(),
  userId: userId(),
  provider: text("provider").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  status: text("status", { enum: ["ok", "error", "auth_error", "never_synced"] }).notNull().default("never_synced"),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  /** AES-256-GCM envelope, see lib/crypto.ts. Never sent to a browser. */
  secrets: text("secrets"),
  lastSyncAt: at("last_sync_at"),
  lastProgressSyncAt: at("last_progress_sync_at"),
  lastError: text("last_error"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("integration_provider").on(t.userId, t.provider)]);

export const syncRuns = pgTable("sync_runs", {
  id: id(),
  userId: userId(),
  provider: text("provider").notNull(),
  kind: text("kind").notNull(),
  trigger: text("trigger", { enum: ["manual", "scheduled", "import"] }).notNull(),
  status: text("status", { enum: ["queued", "running", "succeeded", "partial", "failed"] }).notNull().default("queued"),
  processed: integer("processed").notNull().default(0),
  total: integer("total"),
  added: integer("added").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  removed: integer("removed").notNull().default(0),
  message: text("message"),
  createdAt: createdAt(),
  startedAt: at("started_at"),
  finishedAt: at("finished_at"),
}, (t) => [index().on(t.userId, t.createdAt)]);

export const jobs = pgTable("jobs", {
  id: id(),
  type: text("type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  /** At most one queued or running job may hold a given key. */
  uniqueKey: text("unique_key"),
  status: text("status", { enum: ["queued", "running", "done", "failed"] }).notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  runAt: at("run_at").notNull().defaultNow(),
  lockedAt: at("locked_at"),
  finishedAt: at("finished_at"),
  lastError: text("last_error"),
  createdAt: createdAt(),
}, (t) => [
  index("jobs_ready").on(t.runAt).where(sql`${t.status} = 'queued'`),
  uniqueIndex("jobs_unique_live").on(t.uniqueKey).where(sql`${t.status} in ('queued','running')`),
]);

/** Locally cached copy of remote artwork. Safe to delete; it is fetched again when needed. */
export const artworkCache = pgTable("artwork_cache", {
  urlHash: text("url_hash").primaryKey(),
  url: text("url").notNull(),
  status: text("status", { enum: ["ok", "error"] }).notNull(),
  accent: text("accent"),
  error: text("error"),
  fetchedAt: at("fetched_at").notNull().defaultNow(),
});

/* ───────────────────────── Tracking ───────────────────────── */

export const playthroughs = pgTable("playthroughs", {
  id: id(),
  userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  number: integer("number").notNull(),
  status: text("status", { enum: ["playing", "paused", "completed", "abandoned"] }).notNull().default("playing"),
  platform: text("platform"),
  startedAt: at("started_at").notNull(),
  endedAt: at("ended_at"),
  /** Imported playtime and achievements at the moment tracking began, so later progress can be told apart. */
  baseline: jsonb("baseline").$type<ProgressBaseline>().notNull(),
  notes: text("notes"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("playthrough_number").on(t.gameId, t.number),
  uniqueIndex("playthrough_one_live").on(t.gameId).where(sql`${t.status} in ('playing','paused')`),
  index().on(t.userId, t.status),
]);

export const gamingSessions = pgTable("gaming_sessions", {
  id: id(),
  userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  playthroughId: uuid("playthrough_id").references(() => playthroughs.id, { onDelete: "set null" }),
  startedAt: at("started_at").notNull(),
  /** Null while the session timer is running. */
  endedAt: at("ended_at"),
  minutes: integer("minutes"),
  platform: text("platform"),
  notes: text("notes"),
  source: text("source", { enum: ["manual", "timer"] }).notNull().default("manual"),
  /** True when a platform (Steam, for example) already counts this time, so it must not be added again. */
  platformCounted: boolean("platform_counted").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [
  index().on(t.gameId, t.startedAt),
  index().on(t.userId, t.startedAt),
  uniqueIndex("one_running_timer").on(t.userId).where(sql`${t.endedAt} is null`),
  check("session_minutes_valid", sql`${t.minutes} is null or ${t.minutes} >= 0`),
]);

export const playtimeSnapshots = pgTable("playtime_snapshots", {
  id: id(),
  ownershipId: uuid("ownership_id").notNull().references(() => gameOwnership.id, { onDelete: "cascade" }),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  userId: userId(),
  minutes: integer("minutes").notNull(),
  /** Growth since the previous snapshot. Null on the first, whose total cannot be dated. */
  delta: integer("delta"),
  capturedAt: at("captured_at").notNull(),
}, (t) => [index().on(t.ownershipId, t.capturedAt), index().on(t.userId, t.capturedAt), index().on(t.gameId, t.capturedAt)]);

/** The user's correction to total playtime. Imported values stay as they were. */
export const playtimeAdjustments = pgTable("playtime_adjustments", {
  id: id(), userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  minutes: integer("minutes").notNull(),
  reason: text("reason"),
  createdAt: createdAt(),
}, (t) => [index().on(t.gameId)]);

export const achievements = pgTable("achievements", {
  id: id(),
  userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  ownershipId: uuid("ownership_id").notNull().references(() => gameOwnership.id, { onDelete: "cascade" }),
  apiName: text("api_name").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  iconUrl: text("icon_url"),
  iconLockedUrl: text("icon_locked_url"),
  hidden: boolean("hidden").notNull().default(false),
  globalPercent: real("global_percent"),
  unlocked: boolean("unlocked").notNull().default(false),
  unlockedAt: at("unlocked_at"),
  /** True when the provider gave no unlock time and unlockedAt is when Gamebound first noticed. */
  unlockEstimated: boolean("unlock_estimated").notNull().default(false),
  sort: integer("sort").notNull().default(0),
}, (t) => [
  uniqueIndex("achievement_api").on(t.ownershipId, t.apiName),
  index().on(t.gameId, t.unlocked),
  index().on(t.userId, t.unlockedAt),
]);

export const achievementSnapshots = pgTable("achievement_snapshots", {
  id: id(), userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  unlocked: integer("unlocked").notNull(),
  total: integer("total").notNull(),
  capturedAt: at("captured_at").notNull(),
}, (t) => [index().on(t.gameId, t.capturedAt)]);

export const COMPLETION_TYPES = ["main", "main_extra", "full", "personal_goal", "other"] as const;

export const completions = pgTable("completions", {
  id: id(), userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  playthroughId: uuid("playthrough_id").references(() => playthroughs.id, { onDelete: "set null" }),
  attemptId: uuid("attempt_id").references((): AnyPgColumn => monthlyAttempts.id, { onDelete: "set null" }),
  type: text("type", { enum: COMPLETION_TYPES }).notNull(),
  completedAt: at("completed_at").notNull(),
  playtimeMinutes: integer("playtime_minutes"),
  achievementsUnlocked: integer("achievements_unlocked"),
  achievementsTotal: integer("achievements_total"),
  note: text("note"),
  createdAt: createdAt(),
}, (t) => [index().on(t.userId, t.completedAt), index().on(t.gameId)]);

export const reviews = pgTable("reviews", {
  id: id(), userId: userId(),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  playthroughId: uuid("playthrough_id").references(() => playthroughs.id, { onDelete: "set null" }),
  overall: numeric("overall", { precision: 3, scale: 1, mode: "number" }),
  ratings: jsonb("ratings").$type<Record<string, number>>().notNull().default({}),
  body: jsonb("body").$type<RichDoc>(),
  bodyText: text("body_text").notNull().default(""),
  favouriteMoments: text("favourite_moments"),
  liked: text("liked"),
  disliked: text("disliked"),
  wouldRecommend: boolean("would_recommend"),
  wouldReplay: boolean("would_replay"),
  favouriteScreenshotId: uuid("favourite_screenshot_id").references(() => screenshots.id, { onDelete: "set null" }),
  reviewedAt: at("reviewed_at").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("review_per_playthrough").on(t.playthroughId).where(sql`${t.playthroughId} is not null`),
  index().on(t.gameId, t.reviewedAt),
  index().on(t.userId, t.reviewedAt),
  check("review_overall_range", sql`${t.overall} is null or (${t.overall} >= 0 and ${t.overall} <= 10 and ${t.overall} * 2 = floor(${t.overall} * 2))`),
]);

/* ───────────────────────── Game of the Month ───────────────────────── */

export const CHALLENGE_STATES = ["AVAILABLE", "SHORTLIST_GENERATED", "ACTIVE", "REPLACEMENT_AVAILABLE", "COMPLETED", "CLOSED", "UNFINISHED", "ARCHIVED"] as const;

export const monthlyChallenges = pgTable("monthly_challenges", {
  id: id(), userId: userId(),
  /** First day of the month in the user's timezone. */
  month: date("month").notNull(),
  state: text("state", { enum: CHALLENGE_STATES }).notNull().default("AVAILABLE"),
  themeId: uuid("theme_id").references(() => monthlyThemes.id, { onDelete: "set null" }),
  theme: jsonb("theme").$type<ThemeSnapshot>(),
  themeDisabled: boolean("theme_disabled").notNull().default(false),
  rerollUsedAt: at("reroll_used_at"),
  completedAt: at("completed_at"),
  closedAt: at("closed_at"),
  endedAt: at("ended_at"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("challenge_month").on(t.userId, t.month),
  check("challenge_month_first", sql`extract(day from ${t.month}) = 1`),
  check("challenge_state_valid", oneOf(t.state, CHALLENGE_STATES)),
]);

export const monthlyAttempts = pgTable("monthly_attempts", {
  id: id(), userId: userId(),
  challengeId: uuid("challenge_id").notNull().references(() => monthlyChallenges.id, { onDelete: "cascade" }),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "restrict" }),
  playthroughId: uuid("playthrough_id").references(() => playthroughs.id, { onDelete: "set null" }),
  shortlistId: uuid("shortlist_id").references(() => monthlyShortlists.id, { onDelete: "set null" }),
  sequence: integer("sequence").notNull(),
  status: text("status", { enum: ["active", "completed", "abandoned", "stopped", "rerolled", "unfinished"] }).notNull().default("active"),
  selectedAt: at("selected_at").notNull(),
  endedAt: at("ended_at"),
  filters: jsonb("filters").$type<SelectionFilters>().notNull(),
  theme: jsonb("theme").$type<ThemeSnapshot>(),
  eligibility: jsonb("eligibility").$type<EligibilitySnapshot>().notNull(),
  baseline: jsonb("baseline").$type<ProgressBaseline>().notNull(),
  finalPlaytimeMinutes: integer("final_playtime_minutes"),
  challengeMinutes: integer("challenge_minutes"),
  achievementsUnlocked: integer("achievements_unlocked"),
  achievementsTotal: integer("achievements_total"),
  abandonReason: text("abandon_reason"),
  abandonNote: text("abandon_note"),
}, (t) => [
  uniqueIndex("attempt_sequence").on(t.challengeId, t.sequence),
  uniqueIndex("attempt_one_active").on(t.userId).where(sql`${t.status} = 'active'`),
  uniqueIndex("attempt_one_completed").on(t.challengeId).where(sql`${t.status} = 'completed'`),
  index().on(t.gameId),
]);

export const monthlyShortlists = pgTable("monthly_shortlists", {
  id: id(),
  challengeId: uuid("challenge_id").notNull().references(() => monthlyChallenges.id, { onDelete: "cascade" }),
  sequence: integer("sequence").notNull(),
  kind: text("kind", { enum: ["initial", "reroll", "replacement"] }).notNull(),
  status: text("status", { enum: ["open", "committed", "superseded", "expired"] }).notNull().default("open"),
  filters: jsonb("filters").$type<SelectionFilters>().notNull(),
  eligibleCount: integer("eligible_count").notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("shortlist_sequence").on(t.challengeId, t.sequence),
  uniqueIndex("shortlist_one_open").on(t.challengeId).where(sql`${t.status} = 'open'`),
]);

export const monthlyCandidates = pgTable("monthly_candidates", {
  shortlistId: uuid("shortlist_id").notNull().references(() => monthlyShortlists.id, { onDelete: "cascade" }),
  gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  snapshot: jsonb("snapshot").$type<ShortCandidate>().notNull(),
}, (t) => [primaryKey({ columns: [t.shortlistId, t.gameId] })]);

export const monthlyThemes = pgTable("monthly_themes", {
  id: id(), userId: userId(),
  name: text("name").notNull(),
  description: text("description"),
  filters: jsonb("filters").$type<SelectionFilters>().notNull(),
  /** 1–12: applies every year in that month unless a specific month is assigned. */
  repeatMonth: integer("repeat_month"),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("theme_repeat").on(t.userId, t.repeatMonth).where(sql`${t.repeatMonth} is not null`),
  check("theme_repeat_range", sql`${t.repeatMonth} is null or ${t.repeatMonth} between 1 and 12`),
]);

export const themeAssignments = pgTable("theme_assignments", {
  userId: userId(),
  month: date("month").notNull(),
  themeId: uuid("theme_id").notNull().references(() => monthlyThemes.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.month] })]);

export const coinAccounts = pgTable("coin_accounts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  balance: integer("balance").notNull(),
}, (t) => [check("coin_balance_positive", sql`${t.balance} >= 0`)]);

/** Append-only ledger. A trigger in the first migration rejects updates and deletes. */
export const coinTransactions = pgTable("coin_transactions", {
  id: id(), userId: userId(),
  type: text("type", { enum: ["opening_balance", "completion_reward", "abandonment"] }).notNull(),
  amount: integer("amount").notNull(),
  balanceBefore: integer("balance_before").notNull(),
  balanceAfter: integer("balance_after").notNull(),
  challengeId: uuid("challenge_id").references(() => monthlyChallenges.id, { onDelete: "restrict" }),
  attemptId: uuid("attempt_id").references(() => monthlyAttempts.id, { onDelete: "restrict" }),
  gameId: uuid("game_id").references(() => games.id, { onDelete: "restrict" }),
  reason: text("reason"),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("coin_idempotency").on(t.userId, t.idempotencyKey),
  check("coin_arithmetic", sql`${t.balanceAfter} = ${t.balanceBefore} + ${t.amount} and ${t.balanceAfter} >= 0`),
]);

/* ───────────────────────── Journal & screenshots ───────────────────────── */

export const journalEntries = pgTable("journal_entries", {
  id: id(), userId: userId(),
  gameId: uuid("game_id").references(() => games.id, { onDelete: "set null" }),
  playthroughId: uuid("playthrough_id").references(() => playthroughs.id, { onDelete: "set null" }),
  challengeId: uuid("challenge_id").references(() => monthlyChallenges.id, { onDelete: "set null" }),
  title: text("title"),
  content: jsonb("content").$type<RichDoc>().notNull(),
  contentText: text("content_text").notNull().default(""),
  wordCount: integer("word_count").notNull().default(0),
  /** The moment the entry is about. createdAt is when it was really written; the two are never conflated. */
  entryAt: at("entry_at").notNull(),
  retrospective: boolean("retrospective").notNull().default(false),
  playtimeMinutes: integer("playtime_minutes"),
  sessionMinutes: integer("session_minutes"),
  progress: text("progress"),
  search: tsvector("search").generatedAlwaysAs(
    (): SQL => sql`setweight(to_tsvector('english', coalesce(${journalEntries.title}, '')), 'A') || to_tsvector('english', ${journalEntries.contentText})`,
  ),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: at("deleted_at"),
}, (t) => [
  index().on(t.userId, t.entryAt),
  index().on(t.gameId, t.entryAt),
  index().on(t.challengeId),
  index("journal_search_gin").using("gin", t.search),
]);

export const journalDrafts = pgTable("journal_drafts", {
  id: id(), userId: userId(),
  /** Set when the draft edits an existing entry. */
  entryId: uuid("entry_id").references(() => journalEntries.id, { onDelete: "cascade" }),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.userId, t.updatedAt), uniqueIndex("draft_per_entry").on(t.entryId).where(sql`${t.entryId} is not null`)]);

export const journalEntryTags = pgTable("journal_entry_tags", {
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id, { onDelete: "cascade" }),
  tagId: uuid("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.entryId, t.tagId] }), index().on(t.tagId)]);

export const screenshots = pgTable("screenshots", {
  id: id(), userId: userId(),
  gameId: uuid("game_id").references(() => games.id, { onDelete: "set null" }),
  hash: text("hash").notNull(),
  extension: text("extension").notNull(),
  mime: text("mime").notNull(),
  originalFilename: text("original_filename").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
  capturedAt: at("captured_at").notNull(),
  capturedEstimated: boolean("captured_estimated").notNull().default(false),
  uploadedAt: at("uploaded_at").notNull().defaultNow(),
  caption: text("caption"),
  source: text("source", { enum: ["upload", "companion", "folder"] }).notNull(),
  sourcePath: text("source_path"),
  deviceId: uuid("device_id").references(() => pairedDevices.id, { onDelete: "set null" }),
  /** inbox: waiting for review. library: kept. dismissed: hidden from the inbox, file kept. */
  status: text("status", { enum: ["inbox", "library", "dismissed"] }).notNull().default("library"),
  matchReason: text("match_reason"),
  favourite: boolean("favourite").notNull().default(false),
  spoiler: boolean("spoiler").notNull().default(false),
}, (t) => [
  uniqueIndex("screenshot_hash").on(t.userId, t.hash),
  index().on(t.userId, t.status, t.capturedAt),
  index().on(t.gameId, t.capturedAt),
  index().on(t.userId, t.capturedAt),
]);

/** Restrict: an original used by a journal entry cannot be deleted from under it. */
export const journalScreenshots = pgTable("journal_screenshots", {
  entryId: uuid("entry_id").notNull().references(() => journalEntries.id, { onDelete: "cascade" }),
  screenshotId: uuid("screenshot_id").notNull().references(() => screenshots.id, { onDelete: "restrict" }),
  position: integer("position").notNull(),
}, (t) => [primaryKey({ columns: [t.entryId, t.screenshotId] }), index().on(t.screenshotId)]);

export const pairedDevices = pgTable("paired_devices", {
  id: id(), userId: userId(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  scopes: strings("scopes"),
  createdAt: createdAt(),
  lastSeenAt: at("last_seen_at"),
  revokedAt: at("revoked_at"),
});

export const pairingCodes = pgTable("pairing_codes", {
  codeHash: text("code_hash").primaryKey(),
  userId: userId(),
  expiresAt: at("expires_at").notNull(),
});

export const watchedFolders = pgTable("watched_folders", {
  id: id(), userId: userId(),
  path: text("path").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  lastScanAt: at("last_scan_at"),
  lastError: text("last_error"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("watched_folder_path").on(t.userId, t.path)]);

/** Directory mtimes let a scan skip directories that have not changed. */
export const watchedPaths = pgTable("watched_paths", {
  folderId: uuid("folder_id").notNull().references(() => watchedFolders.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  mtimeMs: bigint("mtime_ms", { mode: "number" }).notNull(),
  isDir: boolean("is_dir").notNull(),
  error: text("error"),
}, (t) => [primaryKey({ columns: [t.folderId, t.path] })]);

/* ───────────────────────── Awards & notifications ───────────────────────── */

export const awardCategories = pgTable("award_categories", {
  id: id(), userId: userId(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["game", "moment", "screenshot"] }).notNull().default("game"),
  sort: integer("sort").notNull().default(0),
  archived: boolean("archived").notNull().default(false),
}, (t) => [uniqueIndex("award_category_name").on(t.userId, sql`lower(${t.name})`)]);

export const awardNominations = pgTable("award_nominations", {
  id: id(), userId: userId(),
  categoryId: uuid("category_id").notNull().references(() => awardCategories.id, { onDelete: "cascade" }),
  year: integer("year").notNull(),
  gameId: uuid("game_id").references(() => games.id, { onDelete: "cascade" }),
  screenshotId: uuid("screenshot_id").references(() => screenshots.id, { onDelete: "set null" }),
  entryId: uuid("entry_id").references(() => journalEntries.id, { onDelete: "set null" }),
  result: text("result", { enum: ["nominee", "runner_up", "winner"] }).notNull().default("nominee"),
  note: text("note"),
  createdAt: createdAt(),
}, (t) => [
  index().on(t.userId, t.year),
  uniqueIndex("award_one_winner").on(t.categoryId, t.year).where(sql`${t.result} = 'winner'`),
]);

export const notifications = pgTable("notifications", {
  id: id(), userId: userId(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  url: text("url"),
  /** One notification per event, however many times the scheduler looks at it. */
  dedupeKey: text("dedupe_key").notNull(),
  createdAt: createdAt(),
  readAt: at("read_at"),
}, (t) => [uniqueIndex("notification_dedupe").on(t.userId, t.dedupeKey), index().on(t.userId, t.createdAt)]);

export const notificationDeliveries = pgTable("notification_deliveries", {
  notificationId: uuid("notification_id").notNull().references(() => notifications.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(),
  status: text("status", { enum: ["pending", "sent", "failed"] }).notNull().default("pending"),
  error: text("error"),
  sentAt: at("sent_at"),
}, (t) => [primaryKey({ columns: [t.notificationId, t.channel] })]);

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(), userId: userId(),
  endpoint: text("endpoint").notNull().unique(),
  keys: jsonb("keys").$type<{ p256dh: string; auth: string }>().notNull(),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
});

export const backupRuns = pgTable("backup_runs", {
  id: id(),
  name: text("name").notNull(),
  trigger: text("trigger", { enum: ["manual", "scheduled"] }).notNull(),
  status: text("status", { enum: ["running", "succeeded", "failed"] }).notNull(),
  bytes: bigint("bytes", { mode: "number" }),
  verifiedAt: at("verified_at"),
  error: text("error"),
  startedAt: at("started_at").notNull().defaultNow(),
  finishedAt: at("finished_at"),
});

export type Game = typeof games.$inferSelect;
export type Ownership = typeof gameOwnership.$inferSelect;
export type Playthrough = typeof playthroughs.$inferSelect;
export type Challenge = typeof monthlyChallenges.$inferSelect;
export type Attempt = typeof monthlyAttempts.$inferSelect;
export type JournalEntry = typeof journalEntries.$inferSelect;
export type Screenshot = typeof screenshots.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type Achievement = typeof achievements.$inferSelect;
export type GameStatus = (typeof GAME_STATUSES)[number];
export type Storefront = (typeof STOREFRONTS)[number];
export type ChallengeState = (typeof CHALLENGE_STATES)[number];
