CREATE TABLE "youtube_video" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text,
	"channel" text,
	"duration_sec" integer,
	"checked_at" timestamp with time zone NOT NULL,
	"missing" boolean DEFAULT false NOT NULL
);
