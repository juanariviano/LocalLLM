CREATE TYPE "public"."memory_job_status" AS ENUM('pending', 'running', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."memory_suggestion_status" AS ENUM('pending', 'approved', 'dismissed');--> statement-breakpoint
CREATE TABLE "memory_extraction_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_message_id" uuid NOT NULL,
	"status" "memory_job_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"worker_token" uuid,
	"lease_until" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_extraction_jobs_source_message_id_unique" UNIQUE("source_message_id"),
	CONSTRAINT "memory_extraction_jobs_attempts_check" CHECK ("memory_extraction_jobs"."attempts" >= 0),
	CONSTRAINT "memory_extraction_jobs_lease_check" CHECK (("memory_extraction_jobs"."status" = 'running' AND "memory_extraction_jobs"."worker_token" IS NOT NULL AND "memory_extraction_jobs"."lease_until" IS NOT NULL) OR ("memory_extraction_jobs"."status" <> 'running' AND "memory_extraction_jobs"."worker_token" IS NULL AND "memory_extraction_jobs"."lease_until" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "memory_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"content" text NOT NULL,
	"category" text NOT NULL,
	"importance_score" real NOT NULL,
	"status" "memory_suggestion_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_suggestions_importance_check" CHECK ("memory_suggestions"."importance_score" BETWEEN 0 AND 1)
);
--> statement-breakpoint
ALTER TABLE "memory_extraction_jobs" ADD CONSTRAINT "memory_extraction_jobs_source_message_id_messages_id_fk" FOREIGN KEY ("source_message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_suggestions" ADD CONSTRAINT "memory_suggestions_job_id_memory_extraction_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."memory_extraction_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memory_extraction_jobs_queue_idx" ON "memory_extraction_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "memory_suggestions_job_idx" ON "memory_suggestions" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "memory_suggestions_review_idx" ON "memory_suggestions" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "memory_suggestions_pending_content_idx" ON "memory_suggestions" USING btree (md5(lower(btrim(regexp_replace("content", '[[:space:]]+', ' ', 'g'))))) WHERE "memory_suggestions"."status" = 'pending';