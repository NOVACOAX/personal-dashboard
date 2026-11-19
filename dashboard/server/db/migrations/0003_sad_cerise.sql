CREATE TABLE "book" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"kavita_series_id" integer,
	"kavita_library_id" integer,
	"open_library_key" text,
	"title" text NOT NULL,
	"authors" text[] DEFAULT '{}'::text[] NOT NULL,
	"year" integer,
	"pages" integer,
	"genres" text[] DEFAULT '{}'::text[] NOT NULL,
	"description" text,
	"cover_ref" text,
	"status" text DEFAULT 'not-started' NOT NULL,
	"rating" smallint,
	"progress_page" integer,
	"edited" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "book_kavita_series_id_unique" UNIQUE("kavita_series_id")
);
--> statement-breakpoint
CREATE TABLE "book_highlight" (
	"id" serial PRIMARY KEY NOT NULL,
	"book_id" integer NOT NULL,
	"quote" text NOT NULL,
	"page" integer,
	"chapter" text,
	"color" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "book_note" (
	"id" serial PRIMARY KEY NOT NULL,
	"book_id" integer NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "book_highlight" ADD CONSTRAINT "book_highlight_book_id_book_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."book"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "book_note" ADD CONSTRAINT "book_note_book_id_book_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."book"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "book_highlight_book_id" ON "book_highlight" USING btree ("book_id");--> statement-breakpoint
CREATE INDEX "book_note_book_id" ON "book_note" USING btree ("book_id");