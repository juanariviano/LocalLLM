ALTER TYPE "public"."message_status" ADD VALUE 'superseded';--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "reply_to_message_id" uuid;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_message_id_messages_id_fk" FOREIGN KEY ("reply_to_message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_reply_to_idx" ON "messages" USING btree ("reply_to_message_id");
--> statement-breakpoint
UPDATE "messages" AS reply
SET "reply_to_message_id" = (
  SELECT prompt."id"
  FROM "messages" AS prompt
  WHERE prompt."conversation_id" = reply."conversation_id"
    AND prompt."role" = 'user'
    AND (prompt."created_at", prompt."id") < (reply."created_at", reply."id")
  ORDER BY prompt."created_at" DESC, prompt."id" DESC
  LIMIT 1
)
WHERE reply."role" = 'assistant' AND reply."reply_to_message_id" IS NULL;
