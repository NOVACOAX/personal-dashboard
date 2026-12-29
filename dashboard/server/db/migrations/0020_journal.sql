CREATE TABLE "journal_link" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_kind" text NOT NULL,
	"item_id" integer NOT NULL,
	"entry_id" text NOT NULL,
	"cover_hash" text,
	"signature" text,
	"pushed_at" timestamp with time zone,
	"state" text NOT NULL,
	"error" text,
	CONSTRAINT "journal_link_entry_id_unique" UNIQUE("entry_id")
);
--> statement-breakpoint
ALTER TABLE "book" ADD COLUMN "journal_auto" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "book_highlight" ADD COLUMN "journal" boolean;--> statement-breakpoint
ALTER TABLE "book_note" ADD COLUMN "journal" boolean;--> statement-breakpoint
CREATE UNIQUE INDEX "journal_link_item" ON "journal_link" USING btree ("item_kind","item_id");