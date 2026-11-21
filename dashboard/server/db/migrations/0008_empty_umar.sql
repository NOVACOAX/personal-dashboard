CREATE TABLE "youtube_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"video_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"title" text,
	"channel" text,
	"header" text
);
--> statement-breakpoint
ALTER TABLE "youtube_video" ADD COLUMN "category_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "youtube_history_video_at" ON "youtube_history" USING btree ("video_id","at");