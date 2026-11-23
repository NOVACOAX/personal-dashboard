CREATE TABLE "client_action" (
	"client_id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"result" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "habit" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"schedule" jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "habit_key_unique" UNIQUE("key"),
	CONSTRAINT "habit_client_id_unique" UNIQUE("client_id")
);
--> statement-breakpoint
CREATE TABLE "habit_goal" (
	"habit_id" integer NOT NULL,
	"from_date" date NOT NULL,
	"target" real NOT NULL,
	CONSTRAINT "habit_goal_habit_id_from_date_pk" PRIMARY KEY("habit_id","from_date")
);
--> statement-breakpoint
CREATE TABLE "habit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"habit_id" integer NOT NULL,
	"plant_id" integer,
	"at" timestamp with time zone NOT NULL,
	"utc_offset_min" smallint,
	"amount" real DEFAULT 1 NOT NULL,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plant" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"every_days" integer NOT NULL,
	"client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "plant_client_id_unique" UNIQUE("client_id")
);
--> statement-breakpoint
ALTER TABLE "habit_goal" ADD CONSTRAINT "habit_goal_habit_id_habit_id_fk" FOREIGN KEY ("habit_id") REFERENCES "public"."habit"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habit_log" ADD CONSTRAINT "habit_log_habit_id_habit_id_fk" FOREIGN KEY ("habit_id") REFERENCES "public"."habit"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habit_log" ADD CONSTRAINT "habit_log_plant_id_plant_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "habit_log_client_plant" ON "habit_log" USING btree ("client_id",coalesce("plant_id", 0));--> statement-breakpoint
CREATE INDEX "habit_log_habit_at" ON "habit_log" USING btree ("habit_id","at");