CREATE TABLE "reminder_device" (
	"device_token_id" integer PRIMARY KEY NOT NULL,
	"topic" text NOT NULL,
	"kind" text,
	"ntfy_user" text,
	"ntfy_token" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminder_device_topic_unique" UNIQUE("topic")
);
--> statement-breakpoint
ALTER TABLE "reminder_device" ADD CONSTRAINT "reminder_device_device_token_id_device_token_id_fk" FOREIGN KEY ("device_token_id") REFERENCES "public"."device_token"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Build 1 kept topics in the `reminders.devices` setting. Copy them, guessing each device's kind from its name.
INSERT INTO "reminder_device" ("device_token_id", "topic", "kind")
SELECT (d->>'deviceTokenId')::int, d->>'topic',
  CASE WHEN t."name" ILIKE '%android%' THEN 'android' WHEN t."name" ILIKE '%iphone%' THEN 'iphone' WHEN t."name" ILIKE '%mac%' THEN 'mac' END
FROM "setting" s
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s."value") = 'array' THEN s."value" ELSE '[]'::jsonb END) d
JOIN "device_token" t ON t."id" = (d->>'deviceTokenId')::int
WHERE s."key" = 'reminders.devices' AND d->>'topic' IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- The setting, and the phone test's overnight check, are retired.
DELETE FROM "setting" WHERE "key" IN ('reminders.devices', 'reminders.overnightCheckUntil');
