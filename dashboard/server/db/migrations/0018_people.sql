CREATE TABLE "contact" (
	"resource_name" text PRIMARY KEY NOT NULL,
	"etag" text NOT NULL,
	"display_name" text NOT NULL,
	"data" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "person" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_edited" boolean DEFAULT false NOT NULL,
	"contact_resource" text,
	"immich_person_id" text,
	"relation_to_me" text,
	"photo" jsonb,
	"age_typed" integer,
	"age_typed_at" timestamp with time zone,
	"local" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "person_contact_resource_unique" UNIQUE("contact_resource"),
	CONSTRAINT "person_immich_person_id_unique" UNIQUE("immich_person_id")
);
--> statement-breakpoint
CREATE TABLE "person_relation" (
	"id" serial PRIMARY KEY NOT NULL,
	"a_id" integer NOT NULL,
	"b_id" integer NOT NULL,
	"a_word" text NOT NULL,
	"b_word" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "person_relation" ADD CONSTRAINT "person_relation_a_id_person_id_fk" FOREIGN KEY ("a_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_relation" ADD CONSTRAINT "person_relation_b_id_person_id_fk" FOREIGN KEY ("b_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "person_relation_pair" ON "person_relation" USING btree ("a_id","b_id");--> statement-breakpoint
-- Calendar events now store guest emails: read the last 12 months again (stage 3 people, spec §3).
DELETE FROM "setting" WHERE "key" = 'calendar.backfillDone';
