CREATE TABLE "book_series" (
	"id" serial PRIMARY KEY NOT NULL,
	"kavita_series_id" integer NOT NULL,
	"kavita_library_id" integer,
	"title" text NOT NULL,
	"authors" text[] DEFAULT '{}'::text[] NOT NULL,
	"description" text,
	"cover_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "book_series_kavita_series_id_unique" UNIQUE("kavita_series_id")
);
--> statement-breakpoint
ALTER TABLE "book" DROP CONSTRAINT "book_kavita_series_id_unique";--> statement-breakpoint
ALTER TABLE "book" ADD COLUMN "kavita_volume_id" integer;--> statement-breakpoint
ALTER TABLE "book" ADD COLUMN "kavita_chapter_ids" integer[] DEFAULT '{}'::int[] NOT NULL;--> statement-breakpoint
ALTER TABLE "book" ADD COLUMN "series_id" integer;--> statement-breakpoint
ALTER TABLE "book" ADD COLUMN "series_index" real;--> statement-breakpoint
ALTER TABLE "book" ADD CONSTRAINT "book_series_id_book_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."book_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "book_kavita_series_id" ON "book" USING btree ("kavita_series_id");--> statement-breakpoint
ALTER TABLE "book" ADD CONSTRAINT "book_kavita_volume_id_unique" UNIQUE("kavita_volume_id");