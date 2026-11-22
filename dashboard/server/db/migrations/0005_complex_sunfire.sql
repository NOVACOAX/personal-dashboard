ALTER TABLE "book_highlight" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "book_highlight" ADD COLUMN "source_id" text;--> statement-breakpoint
ALTER TABLE "book_note" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "book_note" ADD COLUMN "source_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "book_highlight_book_source" ON "book_highlight" USING btree ("book_id","source_id") WHERE source_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "book_note_book_source" ON "book_note" USING btree ("book_id","source_id") WHERE source_id is not null;