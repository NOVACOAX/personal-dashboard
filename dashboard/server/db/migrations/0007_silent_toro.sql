ALTER TABLE "book" ADD COLUMN "notion_page_id" text;--> statement-breakpoint
ALTER TABLE "book" ADD COLUMN "started_on" date;--> statement-breakpoint
ALTER TABLE "book" ADD COLUMN "finished_on" date;--> statement-breakpoint
ALTER TABLE "book" ADD CONSTRAINT "book_notion_page_id_unique" UNIQUE("notion_page_id");