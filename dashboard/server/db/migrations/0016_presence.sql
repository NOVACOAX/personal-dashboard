CREATE TABLE "presence" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"device_token_id" integer NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"idle_sec" integer NOT NULL,
	"video" boolean NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "presence" ADD CONSTRAINT "presence_device_token_id_device_token_id_fk" FOREIGN KEY ("device_token_id") REFERENCES "public"."device_token"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "presence_device_at" ON "presence" USING btree ("device_token_id","at" desc);