CREATE TABLE "game_own_genres" (
	"game_id" uuid NOT NULL,
	"genre_id" uuid NOT NULL,
	CONSTRAINT "game_own_genres_game_id_genre_id_pk" PRIMARY KEY("game_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "own_genres" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_own_genres" ADD CONSTRAINT "game_own_genres_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_own_genres" ADD CONSTRAINT "game_own_genres_genre_id_own_genres_id_fk" FOREIGN KEY ("genre_id") REFERENCES "public"."own_genres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_genres" ADD CONSTRAINT "own_genres_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_own_genres_genre_id_index" ON "game_own_genres" USING btree ("genre_id");--> statement-breakpoint
CREATE UNIQUE INDEX "own_genre_name" ON "own_genres" USING btree ("user_id",lower("name"));--> statement-breakpoint
-- Genres typed by hand before this version were kept as a locked list. Those no source ever supplied become the user's own.
INSERT INTO "own_genres" ("user_id", "name")
SELECT DISTINCT ON (g."user_id", lower(v)) g."user_id", v FROM "game_overrides" o JOIN "games" g ON g."id" = o."game_id", jsonb_array_elements_text(CASE WHEN jsonb_typeof(o."value") = 'array' THEN o."value" ELSE '[]'::jsonb END) v
WHERE o."field" = 'genres' AND NOT EXISTS (
  SELECT 1 FROM "game_metadata" m JOIN "games" x ON x."id" = m."game_id", jsonb_array_elements_text(CASE WHEN jsonb_typeof(m."data"->'genres') = 'array' THEN m."data"->'genres' ELSE '[]'::jsonb END) s
  WHERE x."user_id" = g."user_id" AND lower(s) = lower(v))
ORDER BY g."user_id", lower(v), v
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "game_own_genres" ("game_id", "genre_id")
SELECT DISTINCT o."game_id", n."id" FROM "game_overrides" o JOIN "games" g ON g."id" = o."game_id", jsonb_array_elements_text(CASE WHEN jsonb_typeof(o."value") = 'array' THEN o."value" ELSE '[]'::jsonb END) v, "own_genres" n
WHERE o."field" = 'genres' AND n."user_id" = g."user_id" AND lower(n."name") = lower(v);
--> statement-breakpoint
UPDATE "game_overrides" o SET "value" = coalesce((SELECT jsonb_agg(v ORDER BY i) FROM jsonb_array_elements_text(o."value") WITH ORDINALITY t(v, i)
  WHERE NOT EXISTS (SELECT 1 FROM "game_own_genres" l JOIN "own_genres" n ON n."id" = l."genre_id" WHERE l."game_id" = o."game_id" AND lower(n."name") = lower(v))), '[]'::jsonb)
WHERE o."field" = 'genres' AND jsonb_typeof(o."value") = 'array';
