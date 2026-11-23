CREATE TABLE "health_bucket" (
	"device_id" text NOT NULL,
	"metric" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"bucket_sec" integer NOT NULL,
	"value" real NOT NULL,
	"min" real,
	"max" real,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "health_bucket_device_id_metric_start_at_pk" PRIMARY KEY("device_id","metric","start_at")
);
--> statement-breakpoint
CREATE INDEX "health_bucket_metric_start" ON "health_bucket" USING btree ("metric","start_at");