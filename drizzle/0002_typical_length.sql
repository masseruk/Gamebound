ALTER TABLE "games" ADD COLUMN "typical_length" integer GENERATED ALWAYS AS (coalesce("games"."ttb_main", "games"."ttb_extra")) STORED;--> statement-breakpoint
-- Games without any length are looked up once more, now that editions and ports are followed to the original.
UPDATE "games" SET "metadata_checked_at" = NULL WHERE "deleted_at" IS NULL AND "ttb_main" IS NULL AND "ttb_extra" IS NULL;
