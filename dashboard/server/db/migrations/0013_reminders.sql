CREATE TABLE "reminder" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"device_token_id" integer,
	"topic" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ntfy_id" text,
	"outcome" text,
	"outcome_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "reminder" ADD CONSTRAINT "reminder_device_token_id_device_token_id_fk" FOREIGN KEY ("device_token_id") REFERENCES "public"."device_token"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminder_sent_at" ON "reminder" USING btree ("sent_at");