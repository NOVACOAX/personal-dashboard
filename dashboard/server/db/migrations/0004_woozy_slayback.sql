CREATE TABLE "artist_genre" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"spotify_id" text,
	"mbid" text,
	"genres" text[] DEFAULT '{}'::text[] NOT NULL,
	"checked_at" timestamp with time zone NOT NULL
);
