ALTER TYPE "public"."retrieval_method" ADD VALUE 'hybrid';--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_vector_retrieval_check";--> statement-breakpoint
CREATE INDEX "knowledge_chunks_context_keyword_idx" ON "knowledge_chunks" USING gin (to_tsvector('simple'::regconfig, "content"));--> statement-breakpoint
CREATE INDEX "memories_context_keyword_idx" ON "memories" USING gin (to_tsvector('simple'::regconfig, "content")) WHERE "memories"."is_active" AND "memories"."is_confirmed";--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_vector_retrieval_check" CHECK ("settings"."retrieval_method"::text IN ('exact', 'hybrid'));