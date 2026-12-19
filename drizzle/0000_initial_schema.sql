CREATE TYPE "public"."memory_extraction_method" AS ENUM('manual', 'automatic');--> statement-breakpoint
CREATE TYPE "public"."memory_source_type" AS ENUM('manual', 'message', 'consolidation');--> statement-breakpoint
CREATE TYPE "public"."message_role" AS ENUM('user', 'assistant', 'system', 'tool');--> statement-breakpoint
CREATE TYPE "public"."message_status" AS ENUM('pending', 'streaming', 'completed', 'failed', 'stopped');--> statement-breakpoint
CREATE TYPE "public"."retrieval_method" AS ENUM('exact');--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text DEFAULT 'New chat' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"category" text DEFAULT 'general' NOT NULL,
	"source" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_id" uuid NOT NULL,
	"content" text NOT NULL,
	"chunk_index" integer NOT NULL,
	"embedding" vector(1024) NOT NULL,
	"embedding_model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_chunks_document_position_unique" UNIQUE("knowledge_id","chunk_index"),
	CONSTRAINT "knowledge_chunks_position_check" CHECK ("knowledge_chunks"."chunk_index" >= 0)
);
--> statement-breakpoint
CREATE TABLE "memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content" text NOT NULL,
	"category" text DEFAULT 'general' NOT NULL,
	"source_message_id" uuid,
	"source_type" "memory_source_type" DEFAULT 'manual' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"embedding" vector(1024),
	"embedding_model" text,
	"importance_score" real DEFAULT 0.5 NOT NULL,
	"extraction_method" "memory_extraction_method" DEFAULT 'manual' NOT NULL,
	"is_confirmed" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"access_count" integer DEFAULT 0 NOT NULL,
	"last_accessed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memories_embedding_pair_check" CHECK (("memories"."embedding" IS NULL) = ("memories"."embedding_model" IS NULL)),
	CONSTRAINT "memories_importance_range_check" CHECK ("memories"."importance_score" BETWEEN 0 AND 1),
	CONSTRAINT "memories_access_count_check" CHECK ("memories"."access_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"role" "message_role" NOT NULL,
	"content" text NOT NULL,
	"model" text,
	"status" "message_status" DEFAULT 'completed' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "retrieval_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"retrieved_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"scores" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"retrieval_method" "retrieval_method" DEFAULT 'exact' NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retrieval_logs_message_id_unique" UNIQUE("message_id"),
	CONSTRAINT "retrieval_logs_duration_check" CHECK ("retrieval_logs"."duration_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"llm_model" text DEFAULT 'qwen3.5:9b-q4_K_M' NOT NULL,
	"embedding_model" text DEFAULT 'qwen3-embedding:0.6b' NOT NULL,
	"context_length" integer DEFAULT 4096 NOT NULL,
	"temperature" real DEFAULT 0.3 NOT NULL,
	"max_output_tokens" integer DEFAULT 1024 NOT NULL,
	"memory_enabled" boolean DEFAULT true NOT NULL,
	"auto_memory_enabled" boolean DEFAULT false NOT NULL,
	"retrieval_method" "retrieval_method" DEFAULT 'exact' NOT NULL,
	"retrieval_top_k" integer DEFAULT 5 NOT NULL,
	"similarity_threshold" real DEFAULT 0.45 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_single_row_check" CHECK ("settings"."id" = 1),
	CONSTRAINT "settings_token_budget_check" CHECK ("settings"."max_output_tokens" > 0 AND "settings"."context_length" > "settings"."max_output_tokens"),
	CONSTRAINT "settings_temperature_check" CHECK ("settings"."temperature" BETWEEN 0 AND 2),
	CONSTRAINT "settings_retrieval_top_k_check" CHECK ("settings"."retrieval_top_k" > 0),
	CONSTRAINT "settings_similarity_range_check" CHECK ("settings"."similarity_threshold" BETWEEN -1 AND 1)
);
--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_knowledge_id_knowledge_id_fk" FOREIGN KEY ("knowledge_id") REFERENCES "public"."knowledge"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memories" ADD CONSTRAINT "memories_source_message_id_messages_id_fk" FOREIGN KEY ("source_message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retrieval_logs" ADD CONSTRAINT "retrieval_logs_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversations_recent_idx" ON "conversations" USING btree ("updated_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "knowledge_category_idx" ON "knowledge" USING btree ("category");--> statement-breakpoint
CREATE INDEX "knowledge_chunks_retrieval_model_idx" ON "knowledge_chunks" USING btree ("embedding_model");--> statement-breakpoint
CREATE INDEX "memories_source_message_idx" ON "memories" USING btree ("source_message_id");--> statement-breakpoint
CREATE INDEX "memories_category_idx" ON "memories" USING btree ("category");--> statement-breakpoint
CREATE INDEX "memories_retrieval_model_idx" ON "memories" USING btree ("embedding_model") WHERE "memories"."is_active" AND "memories"."is_confirmed";--> statement-breakpoint
CREATE INDEX "messages_conversation_recent_idx" ON "messages" USING btree ("conversation_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
INSERT INTO "settings" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;
