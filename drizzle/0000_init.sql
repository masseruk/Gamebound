CREATE TABLE "achievement_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"unlocked" integer NOT NULL,
	"total" integer NOT NULL,
	"captured_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "achievements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"ownership_id" uuid NOT NULL,
	"api_name" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"icon_url" text,
	"icon_locked_url" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"global_percent" real,
	"unlocked" boolean DEFAULT false NOT NULL,
	"unlocked_at" timestamp with time zone,
	"unlock_estimated" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "artwork_cache" (
	"url_hash" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"status" text NOT NULL,
	"accent" text,
	"error" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'game' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "award_nominations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"game_id" uuid,
	"screenshot_id" uuid,
	"entry_id" uuid,
	"result" text DEFAULT 'nominee' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backup_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"trigger" text NOT NULL,
	"status" text NOT NULL,
	"bytes" bigint,
	"verified_at" timestamp with time zone,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "coin_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"balance" integer NOT NULL,
	CONSTRAINT "coin_balance_positive" CHECK ("coin_accounts"."balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "coin_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"amount" integer NOT NULL,
	"balance_before" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"challenge_id" uuid,
	"attempt_id" uuid,
	"game_id" uuid,
	"reason" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coin_arithmetic" CHECK ("coin_transactions"."balance_after" = "coin_transactions"."balance_before" + "coin_transactions"."amount" and "coin_transactions"."balance_after" >= 0)
);
--> statement-breakpoint
CREATE TABLE "collection_games" (
	"collection_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_games_collection_id_game_id_pk" PRIMARY KEY("collection_id","game_id")
);
--> statement-breakpoint
CREATE TABLE "collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "completions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"playthrough_id" uuid,
	"attempt_id" uuid,
	"type" text NOT NULL,
	"completed_at" timestamp with time zone NOT NULL,
	"playtime_minutes" integer,
	"achievements_unlocked" integer,
	"achievements_total" integer,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "duplicate_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_a" uuid NOT NULL,
	"game_b" uuid NOT NULL,
	"score" real NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "filter_presets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"name" text NOT NULL,
	"filters" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_metadata" (
	"game_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"data" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_metadata_game_id_provider_pk" PRIMARY KEY("game_id","provider")
);
--> statement-breakpoint
CREATE TABLE "game_overrides" (
	"game_id" uuid NOT NULL,
	"field" text NOT NULL,
	"value" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_overrides_game_id_field_pk" PRIMARY KEY("game_id","field")
);
--> statement-breakpoint
CREATE TABLE "game_ownership" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"storefront" text NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"platform" text DEFAULT 'PC' NOT NULL,
	"region" text,
	"revision" text,
	"status" text DEFAULT 'owned' NOT NULL,
	"playtime_minutes" integer,
	"recent_minutes" integer,
	"last_played_at" timestamp with time zone,
	"has_achievements" boolean,
	"achievements_synced_at" timestamp with time zone,
	"raw" jsonb,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "game_tags" (
	"game_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "game_tags_game_id_tag_id_pk" PRIMARY KEY("game_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"sort_title" text NOT NULL,
	"normalized_title" text NOT NULL,
	"kind" text DEFAULT 'game' NOT NULL,
	"description" text,
	"release_date" date,
	"release_year" integer,
	"developers" text[] DEFAULT '{}'::text[] NOT NULL,
	"publishers" text[] DEFAULT '{}'::text[] NOT NULL,
	"genres" text[] DEFAULT '{}'::text[] NOT NULL,
	"themes" text[] DEFAULT '{}'::text[] NOT NULL,
	"modes" text[] DEFAULT '{}'::text[] NOT NULL,
	"platforms" text[] DEFAULT '{}'::text[] NOT NULL,
	"franchises" text[] DEFAULT '{}'::text[] NOT NULL,
	"countries" text[] DEFAULT '{}'::text[] NOT NULL,
	"single_player" boolean,
	"multiplayer" boolean,
	"ttb_main" integer,
	"ttb_extra" integer,
	"ttb_complete" integer,
	"cover_url" text,
	"banner_url" text,
	"accent" text,
	"igdb_id" integer,
	"metadata_checked_at" timestamp with time zone,
	"status" text DEFAULT 'unknown' NOT NULL,
	"play_history" text DEFAULT 'unknown' NOT NULL,
	"play_history_source" text DEFAULT 'auto' NOT NULL,
	"challenge_excluded" boolean DEFAULT false NOT NULL,
	"hide_memories" boolean DEFAULT false NOT NULL,
	"notes" text,
	"preferred_ownership_id" uuid,
	"search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple', coalesce("games"."title", ''))) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "gaming_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"playthrough_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"minutes" integer,
	"platform" text,
	"notes" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"platform_counted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_minutes_valid" CHECK ("gaming_sessions"."minutes" is null or "gaming_sessions"."minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "integration_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'never_synced' NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secrets" text,
	"last_sync_at" timestamp with time zone,
	"last_progress_sync_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"unique_key" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"entry_id" uuid,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid,
	"playthrough_id" uuid,
	"challenge_id" uuid,
	"title" text,
	"content" jsonb NOT NULL,
	"content_text" text DEFAULT '' NOT NULL,
	"word_count" integer DEFAULT 0 NOT NULL,
	"entry_at" timestamp with time zone NOT NULL,
	"retrospective" boolean DEFAULT false NOT NULL,
	"playtime_minutes" integer,
	"session_minutes" integer,
	"progress" text,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce("journal_entries"."title", '')), 'A') || to_tsvector('english', "journal_entries"."content_text")) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "journal_entry_tags" (
	"entry_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "journal_entry_tags_entry_id_tag_id_pk" PRIMARY KEY("entry_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "journal_screenshots" (
	"entry_id" uuid NOT NULL,
	"screenshot_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "journal_screenshots_entry_id_screenshot_id_pk" PRIMARY KEY("entry_id","screenshot_id")
);
--> statement-breakpoint
CREATE TABLE "monthly_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"challenge_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"playthrough_id" uuid,
	"shortlist_id" uuid,
	"sequence" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"selected_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"filters" jsonb NOT NULL,
	"theme" jsonb,
	"eligibility" jsonb NOT NULL,
	"baseline" jsonb NOT NULL,
	"final_playtime_minutes" integer,
	"challenge_minutes" integer,
	"achievements_unlocked" integer,
	"achievements_total" integer,
	"abandon_reason" text,
	"abandon_note" text
);
--> statement-breakpoint
CREATE TABLE "monthly_candidates" (
	"shortlist_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "monthly_candidates_shortlist_id_game_id_pk" PRIMARY KEY("shortlist_id","game_id")
);
--> statement-breakpoint
CREATE TABLE "monthly_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"month" date NOT NULL,
	"state" text DEFAULT 'AVAILABLE' NOT NULL,
	"theme_id" uuid,
	"theme" jsonb,
	"theme_disabled" boolean DEFAULT false NOT NULL,
	"reroll_used_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_month_first" CHECK (extract(day from "monthly_challenges"."month") = 1),
	CONSTRAINT "challenge_state_valid" CHECK ("monthly_challenges"."state" in ('AVAILABLE', 'SHORTLIST_GENERATED', 'ACTIVE', 'REPLACEMENT_AVAILABLE', 'COMPLETED', 'CLOSED', 'UNFINISHED', 'ARCHIVED'))
);
--> statement-breakpoint
CREATE TABLE "monthly_shortlists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenge_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"filters" jsonb NOT NULL,
	"eligible_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monthly_themes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"filters" jsonb NOT NULL,
	"repeat_month" integer,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "theme_repeat_range" CHECK ("monthly_themes"."repeat_month" is null or "monthly_themes"."repeat_month" between 1 and 12)
);
--> statement-breakpoint
CREATE TABLE "notification_deliveries" (
	"notification_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"sent_at" timestamp with time zone,
	CONSTRAINT "notification_deliveries_notification_id_channel_pk" PRIMARY KEY("notification_id","channel")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"url" text,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "paired_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "paired_devices_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "pairing_codes" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playthroughs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"status" text DEFAULT 'playing' NOT NULL,
	"platform" text,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"baseline" jsonb NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playtime_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"minutes" integer NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playtime_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ownership_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"minutes" integer NOT NULL,
	"delta" integer,
	"captured_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"keys" jsonb NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"window_start" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"playthrough_id" uuid,
	"overall" numeric(3, 1),
	"ratings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"body" jsonb,
	"body_text" text DEFAULT '' NOT NULL,
	"favourite_moments" text,
	"liked" text,
	"disliked" text,
	"would_recommend" boolean,
	"would_replay" boolean,
	"favourite_screenshot_id" uuid,
	"reviewed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_overall_range" CHECK ("reviews"."overall" is null or ("reviews"."overall" >= 0 and "reviews"."overall" <= 10 and "reviews"."overall" * 2 = floor("reviews"."overall" * 2)))
);
--> statement-breakpoint
CREATE TABLE "screenshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game_id" uuid,
	"hash" text NOT NULL,
	"extension" text NOT NULL,
	"mime" text NOT NULL,
	"original_filename" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" bigint NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"captured_estimated" boolean DEFAULT false NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"caption" text,
	"source" text NOT NULL,
	"source_path" text,
	"device_id" uuid,
	"status" text DEFAULT 'library' NOT NULL,
	"match_reason" text,
	"favourite" boolean DEFAULT false NOT NULL,
	"spoiler" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"trigger" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"processed" integer DEFAULT 0 NOT NULL,
	"total" integer,
	"added" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"removed" integer DEFAULT 0 NOT NULL,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "theme_assignments" (
	"user_id" uuid NOT NULL,
	"month" date NOT NULL,
	"theme_id" uuid NOT NULL,
	CONSTRAINT "theme_assignments_user_id_month_pk" PRIMARY KEY("user_id","month")
);
--> statement-breakpoint
CREATE TABLE "user_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"timezone" text DEFAULT 'Europe/London' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"setup_completed_at" timestamp with time zone,
	"setup_step" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "watched_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"path" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_scan_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "watched_paths" (
	"folder_id" uuid NOT NULL,
	"path" text NOT NULL,
	"mtime_ms" bigint NOT NULL,
	"is_dir" boolean NOT NULL,
	"error" text,
	CONSTRAINT "watched_paths_folder_id_path_pk" PRIMARY KEY("folder_id","path")
);
--> statement-breakpoint
ALTER TABLE "achievement_snapshots" ADD CONSTRAINT "achievement_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievement_snapshots" ADD CONSTRAINT "achievement_snapshots_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievements" ADD CONSTRAINT "achievements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievements" ADD CONSTRAINT "achievements_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "achievements" ADD CONSTRAINT "achievements_ownership_id_game_ownership_id_fk" FOREIGN KEY ("ownership_id") REFERENCES "public"."game_ownership"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_categories" ADD CONSTRAINT "award_categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_nominations" ADD CONSTRAINT "award_nominations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_nominations" ADD CONSTRAINT "award_nominations_category_id_award_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."award_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_nominations" ADD CONSTRAINT "award_nominations_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_nominations" ADD CONSTRAINT "award_nominations_screenshot_id_screenshots_id_fk" FOREIGN KEY ("screenshot_id") REFERENCES "public"."screenshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "award_nominations" ADD CONSTRAINT "award_nominations_entry_id_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coin_accounts" ADD CONSTRAINT "coin_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_challenge_id_monthly_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."monthly_challenges"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_attempt_id_monthly_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."monthly_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coin_transactions" ADD CONSTRAINT "coin_transactions_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_games" ADD CONSTRAINT "collection_games_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_games" ADD CONSTRAINT "collection_games_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "completions" ADD CONSTRAINT "completions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "completions" ADD CONSTRAINT "completions_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "completions" ADD CONSTRAINT "completions_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "completions" ADD CONSTRAINT "completions_attempt_id_monthly_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."monthly_attempts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duplicate_suggestions" ADD CONSTRAINT "duplicate_suggestions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duplicate_suggestions" ADD CONSTRAINT "duplicate_suggestions_game_a_games_id_fk" FOREIGN KEY ("game_a") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duplicate_suggestions" ADD CONSTRAINT "duplicate_suggestions_game_b_games_id_fk" FOREIGN KEY ("game_b") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "filter_presets" ADD CONSTRAINT "filter_presets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_metadata" ADD CONSTRAINT "game_metadata_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_overrides" ADD CONSTRAINT "game_overrides_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_ownership" ADD CONSTRAINT "game_ownership_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_ownership" ADD CONSTRAINT "game_ownership_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_tags" ADD CONSTRAINT "game_tags_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_tags" ADD CONSTRAINT "game_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gaming_sessions" ADD CONSTRAINT "gaming_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gaming_sessions" ADD CONSTRAINT "gaming_sessions_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gaming_sessions" ADD CONSTRAINT "gaming_sessions_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_accounts" ADD CONSTRAINT "integration_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_drafts" ADD CONSTRAINT "journal_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_drafts" ADD CONSTRAINT "journal_drafts_entry_id_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_challenge_id_monthly_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."monthly_challenges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entry_tags" ADD CONSTRAINT "journal_entry_tags_entry_id_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entry_tags" ADD CONSTRAINT "journal_entry_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_screenshots" ADD CONSTRAINT "journal_screenshots_entry_id_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_screenshots" ADD CONSTRAINT "journal_screenshots_screenshot_id_screenshots_id_fk" FOREIGN KEY ("screenshot_id") REFERENCES "public"."screenshots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_attempts" ADD CONSTRAINT "monthly_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_attempts" ADD CONSTRAINT "monthly_attempts_challenge_id_monthly_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."monthly_challenges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_attempts" ADD CONSTRAINT "monthly_attempts_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_attempts" ADD CONSTRAINT "monthly_attempts_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_attempts" ADD CONSTRAINT "monthly_attempts_shortlist_id_monthly_shortlists_id_fk" FOREIGN KEY ("shortlist_id") REFERENCES "public"."monthly_shortlists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_candidates" ADD CONSTRAINT "monthly_candidates_shortlist_id_monthly_shortlists_id_fk" FOREIGN KEY ("shortlist_id") REFERENCES "public"."monthly_shortlists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_candidates" ADD CONSTRAINT "monthly_candidates_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_challenges" ADD CONSTRAINT "monthly_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_challenges" ADD CONSTRAINT "monthly_challenges_theme_id_monthly_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."monthly_themes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_shortlists" ADD CONSTRAINT "monthly_shortlists_challenge_id_monthly_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."monthly_challenges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_themes" ADD CONSTRAINT "monthly_themes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paired_devices" ADD CONSTRAINT "paired_devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pairing_codes" ADD CONSTRAINT "pairing_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playthroughs" ADD CONSTRAINT "playthroughs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playthroughs" ADD CONSTRAINT "playthroughs_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playtime_adjustments" ADD CONSTRAINT "playtime_adjustments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playtime_adjustments" ADD CONSTRAINT "playtime_adjustments_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playtime_snapshots" ADD CONSTRAINT "playtime_snapshots_ownership_id_game_ownership_id_fk" FOREIGN KEY ("ownership_id") REFERENCES "public"."game_ownership"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playtime_snapshots" ADD CONSTRAINT "playtime_snapshots_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playtime_snapshots" ADD CONSTRAINT "playtime_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_playthrough_id_playthroughs_id_fk" FOREIGN KEY ("playthrough_id") REFERENCES "public"."playthroughs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_favourite_screenshot_id_screenshots_id_fk" FOREIGN KEY ("favourite_screenshot_id") REFERENCES "public"."screenshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenshots" ADD CONSTRAINT "screenshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenshots" ADD CONSTRAINT "screenshots_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenshots" ADD CONSTRAINT "screenshots_device_id_paired_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."paired_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_assignments" ADD CONSTRAINT "theme_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_assignments" ADD CONSTRAINT "theme_assignments_theme_id_monthly_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."monthly_themes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watched_folders" ADD CONSTRAINT "watched_folders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watched_paths" ADD CONSTRAINT "watched_paths_folder_id_watched_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."watched_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "achievement_snapshots_game_id_captured_at_index" ON "achievement_snapshots" USING btree ("game_id","captured_at");--> statement-breakpoint
CREATE UNIQUE INDEX "achievement_api" ON "achievements" USING btree ("ownership_id","api_name");--> statement-breakpoint
CREATE INDEX "achievements_game_id_unlocked_index" ON "achievements" USING btree ("game_id","unlocked");--> statement-breakpoint
CREATE INDEX "achievements_user_id_unlocked_at_index" ON "achievements" USING btree ("user_id","unlocked_at");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_id_index" ON "auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "award_category_name" ON "award_categories" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "award_nominations_user_id_year_index" ON "award_nominations" USING btree ("user_id","year");--> statement-breakpoint
CREATE UNIQUE INDEX "award_one_winner" ON "award_nominations" USING btree ("category_id","year") WHERE "award_nominations"."result" = 'winner';--> statement-breakpoint
CREATE UNIQUE INDEX "coin_idempotency" ON "coin_transactions" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "collection_games_game_id_index" ON "collection_games" USING btree ("game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "collection_name" ON "collections" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "completions_user_id_completed_at_index" ON "completions" USING btree ("user_id","completed_at");--> statement-breakpoint
CREATE INDEX "completions_game_id_index" ON "completions" USING btree ("game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "duplicate_pair" ON "duplicate_suggestions" USING btree ("game_a","game_b");--> statement-breakpoint
CREATE INDEX "duplicate_suggestions_user_id_status_index" ON "duplicate_suggestions" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "preset_name" ON "filter_presets" USING btree ("user_id","scope",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "ownership_external" ON "game_ownership" USING btree ("user_id","storefront","external_id");--> statement-breakpoint
CREATE INDEX "game_ownership_game_id_index" ON "game_ownership" USING btree ("game_id");--> statement-breakpoint
CREATE INDEX "game_ownership_user_id_storefront_status_index" ON "game_ownership" USING btree ("user_id","storefront","status");--> statement-breakpoint
CREATE INDEX "game_ownership_user_id_platform_index" ON "game_ownership" USING btree ("user_id","platform");--> statement-breakpoint
CREATE INDEX "game_tags_tag_id_index" ON "game_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "games_user_id_sort_title_index" ON "games" USING btree ("user_id","sort_title");--> statement-breakpoint
CREATE INDEX "games_user_id_normalized_title_index" ON "games" USING btree ("user_id","normalized_title");--> statement-breakpoint
CREATE INDEX "games_user_id_status_index" ON "games" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "games_user_id_play_history_index" ON "games" USING btree ("user_id","play_history");--> statement-breakpoint
CREATE INDEX "games_user_id_release_year_index" ON "games" USING btree ("user_id","release_year");--> statement-breakpoint
CREATE INDEX "games_user_id_created_at_index" ON "games" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "games_genres_gin" ON "games" USING gin ("genres");--> statement-breakpoint
CREATE INDEX "games_developers_gin" ON "games" USING gin ("developers");--> statement-breakpoint
CREATE INDEX "games_search_gin" ON "games" USING gin ("search");--> statement-breakpoint
CREATE UNIQUE INDEX "games_user_igdb" ON "games" USING btree ("user_id","igdb_id") WHERE "games"."igdb_id" is not null and "games"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "gaming_sessions_game_id_started_at_index" ON "gaming_sessions" USING btree ("game_id","started_at");--> statement-breakpoint
CREATE INDEX "gaming_sessions_user_id_started_at_index" ON "gaming_sessions" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "one_running_timer" ON "gaming_sessions" USING btree ("user_id") WHERE "gaming_sessions"."ended_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "integration_provider" ON "integration_accounts" USING btree ("user_id","provider");--> statement-breakpoint
CREATE INDEX "jobs_ready" ON "jobs" USING btree ("run_at") WHERE "jobs"."status" = 'queued';--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_unique_live" ON "jobs" USING btree ("unique_key") WHERE "jobs"."status" in ('queued','running');--> statement-breakpoint
CREATE INDEX "journal_drafts_user_id_updated_at_index" ON "journal_drafts" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "draft_per_entry" ON "journal_drafts" USING btree ("entry_id") WHERE "journal_drafts"."entry_id" is not null;--> statement-breakpoint
CREATE INDEX "journal_entries_user_id_entry_at_index" ON "journal_entries" USING btree ("user_id","entry_at");--> statement-breakpoint
CREATE INDEX "journal_entries_game_id_entry_at_index" ON "journal_entries" USING btree ("game_id","entry_at");--> statement-breakpoint
CREATE INDEX "journal_entries_challenge_id_index" ON "journal_entries" USING btree ("challenge_id");--> statement-breakpoint
CREATE INDEX "journal_search_gin" ON "journal_entries" USING gin ("search");--> statement-breakpoint
CREATE INDEX "journal_entry_tags_tag_id_index" ON "journal_entry_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE INDEX "journal_screenshots_screenshot_id_index" ON "journal_screenshots" USING btree ("screenshot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attempt_sequence" ON "monthly_attempts" USING btree ("challenge_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "attempt_one_active" ON "monthly_attempts" USING btree ("user_id") WHERE "monthly_attempts"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "attempt_one_completed" ON "monthly_attempts" USING btree ("challenge_id") WHERE "monthly_attempts"."status" = 'completed';--> statement-breakpoint
CREATE INDEX "monthly_attempts_game_id_index" ON "monthly_attempts" USING btree ("game_id");--> statement-breakpoint
CREATE UNIQUE INDEX "challenge_month" ON "monthly_challenges" USING btree ("user_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "shortlist_sequence" ON "monthly_shortlists" USING btree ("challenge_id","sequence");--> statement-breakpoint
CREATE UNIQUE INDEX "shortlist_one_open" ON "monthly_shortlists" USING btree ("challenge_id") WHERE "monthly_shortlists"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "theme_repeat" ON "monthly_themes" USING btree ("user_id","repeat_month") WHERE "monthly_themes"."repeat_month" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_dedupe" ON "notifications" USING btree ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "notifications_user_id_created_at_index" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "playthrough_number" ON "playthroughs" USING btree ("game_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "playthrough_one_live" ON "playthroughs" USING btree ("game_id") WHERE "playthroughs"."status" in ('playing','paused');--> statement-breakpoint
CREATE INDEX "playthroughs_user_id_status_index" ON "playthroughs" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "playtime_adjustments_game_id_index" ON "playtime_adjustments" USING btree ("game_id");--> statement-breakpoint
CREATE INDEX "playtime_snapshots_ownership_id_captured_at_index" ON "playtime_snapshots" USING btree ("ownership_id","captured_at");--> statement-breakpoint
CREATE INDEX "playtime_snapshots_user_id_captured_at_index" ON "playtime_snapshots" USING btree ("user_id","captured_at");--> statement-breakpoint
CREATE INDEX "playtime_snapshots_game_id_captured_at_index" ON "playtime_snapshots" USING btree ("game_id","captured_at");--> statement-breakpoint
CREATE UNIQUE INDEX "review_per_playthrough" ON "reviews" USING btree ("playthrough_id") WHERE "reviews"."playthrough_id" is not null;--> statement-breakpoint
CREATE INDEX "reviews_game_id_reviewed_at_index" ON "reviews" USING btree ("game_id","reviewed_at");--> statement-breakpoint
CREATE INDEX "reviews_user_id_reviewed_at_index" ON "reviews" USING btree ("user_id","reviewed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "screenshot_hash" ON "screenshots" USING btree ("user_id","hash");--> statement-breakpoint
CREATE INDEX "screenshots_user_id_status_captured_at_index" ON "screenshots" USING btree ("user_id","status","captured_at");--> statement-breakpoint
CREATE INDEX "screenshots_game_id_captured_at_index" ON "screenshots" USING btree ("game_id","captured_at");--> statement-breakpoint
CREATE INDEX "screenshots_user_id_captured_at_index" ON "screenshots" USING btree ("user_id","captured_at");--> statement-breakpoint
CREATE INDEX "sync_runs_user_id_created_at_index" ON "sync_runs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tag_name" ON "tags" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "watched_folder_path" ON "watched_folders" USING btree ("user_id","path");