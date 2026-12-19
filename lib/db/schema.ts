import { sql } from 'drizzle-orm';
import type { RetrievalSource, RetrievalSummary } from '../retrieval/contracts';
import { memoryContentKey } from './memory-content-key';
import { messageSearchVector } from './message-search-vector';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const embeddingDimensions = 1024;

export const messageRole = pgEnum('message_role', ['user', 'assistant', 'system', 'tool']);
export const messageStatus = pgEnum('message_status', ['pending', 'streaming', 'completed', 'failed', 'stopped', 'superseded']);
export const memorySourceType = pgEnum('memory_source_type', ['manual', 'message', 'consolidation']);
export const memoryExtractionMethod = pgEnum('memory_extraction_method', ['manual', 'automatic']);
export const retrievalMethod = pgEnum('retrieval_method', ['exact', 'history', 'hybrid']);
export const memoryJobStatus = pgEnum('memory_job_status', ['pending', 'running', 'completed', 'failed']);
export const memorySuggestionStatus = pgEnum('memory_suggestion_status', ['pending', 'approved', 'dismissed']);

export const conversations = pgTable('conversations', {
  id: uuid().primaryKey().defaultRandom(),
  title: text().notNull().default('New chat'),
  titlePending: boolean('title_pending').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('conversations_recent_idx').on(table.updatedAt.desc(), table.id.desc()),
]);

export const messages = pgTable('messages', {
  id: uuid().primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  replyToMessageId: uuid('reply_to_message_id').references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
  role: messageRole().notNull(),
  content: text().notNull(),
  model: text(),
  status: messageStatus().notNull().default('completed'),
  metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('messages_conversation_recent_idx').on(table.conversationId, table.createdAt.desc(), table.id.desc()),
  index('messages_reply_to_idx').on(table.replyToMessageId),
  index('messages_history_search_idx').using('gin', messageSearchVector(table.content))
    .where(sql`${table.status} = 'completed' AND ${table.role} IN ('user', 'assistant')`),
]);

export const memories = pgTable('memories', {
  id: uuid().primaryKey().defaultRandom(),
  content: text().notNull(),
  category: text().notNull().default('general'),
  sourceMessageId: uuid('source_message_id').references(() => messages.id, { onDelete: 'set null' }),
  sourceType: memorySourceType('source_type').notNull().default('manual'),
  metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  embedding: vector({ dimensions: embeddingDimensions }),
  embeddingModel: text('embedding_model'),
  importanceScore: real('importance_score').notNull().default(0.5),
  extractionMethod: memoryExtractionMethod('extraction_method').notNull().default('manual'),
  isConfirmed: boolean('is_confirmed').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  accessCount: integer('access_count').notNull().default(0),
  lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check('memories_embedding_pair_check', sql`(${table.embedding} IS NULL) = (${table.embeddingModel} IS NULL)`),
  check('memories_importance_range_check', sql`${table.importanceScore} BETWEEN 0 AND 1`),
  check('memories_access_count_check', sql`${table.accessCount} >= 0`),
  index('memories_source_message_idx').on(table.sourceMessageId),
  index('memories_category_idx').on(table.category),
  uniqueIndex('memories_normalized_content_idx').on(memoryContentKey(table.content)),
  index('memories_retrieval_model_idx').on(table.embeddingModel)
    .where(sql`${table.isActive} AND ${table.isConfirmed}`),
  index('memories_context_keyword_idx').using('gin', messageSearchVector(table.content))
    .where(sql`${table.isActive} AND ${table.isConfirmed}`),
]);

export const memoryExtractionJobs = pgTable('memory_extraction_jobs', {
  id: uuid().primaryKey().defaultRandom(),
  sourceMessageId: uuid('source_message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }).unique(),
  status: memoryJobStatus().default('pending').notNull(),
  attempts: integer().default(0).notNull(),
  workerToken: uuid('worker_token'),
  leaseUntil: timestamp('lease_until', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('memory_extraction_jobs_queue_idx').on(table.status, table.createdAt),
  check('memory_extraction_jobs_attempts_check', sql`${table.attempts} >= 0`),
  check('memory_extraction_jobs_lease_check', sql`(${table.status} = 'running' AND ${table.workerToken} IS NOT NULL AND ${table.leaseUntil} IS NOT NULL) OR (${table.status} <> 'running' AND ${table.workerToken} IS NULL AND ${table.leaseUntil} IS NULL)`),
]);

export const memorySuggestions = pgTable('memory_suggestions', {
  id: uuid().primaryKey().defaultRandom(),
  jobId: uuid('job_id').notNull().references(() => memoryExtractionJobs.id, { onDelete: 'cascade' }),
  content: text().notNull(),
  category: text().notNull(),
  importanceScore: real('importance_score').notNull(),
  status: memorySuggestionStatus().default('pending').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('memory_suggestions_job_idx').on(table.jobId),
  index('memory_suggestions_review_idx').on(table.status, table.createdAt.desc()),
  check('memory_suggestions_importance_check', sql`${table.importanceScore} BETWEEN 0 AND 1`),
  uniqueIndex('memory_suggestions_pending_content_idx').on(memoryContentKey(table.content))
    .where(sql`${table.status} = 'pending'`),
]);

export const knowledge = pgTable('knowledge', {
  id: uuid().primaryKey().defaultRandom(),
  title: text().notNull(),
  content: text().notNull(),
  category: text().notNull().default('general'),
  source: text(),
  metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('knowledge_category_idx').on(table.category),
]);

export const knowledgeChunks = pgTable('knowledge_chunks', {
  id: uuid().primaryKey().defaultRandom(),
  knowledgeId: uuid('knowledge_id').notNull().references(() => knowledge.id, { onDelete: 'cascade' }),
  content: text().notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  embedding: vector({ dimensions: embeddingDimensions }).notNull(),
  embeddingModel: text('embedding_model').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique('knowledge_chunks_document_position_unique').on(table.knowledgeId, table.chunkIndex),
  check('knowledge_chunks_position_check', sql`${table.chunkIndex} >= 0`),
  index('knowledge_chunks_retrieval_model_idx').on(table.embeddingModel),
  index('knowledge_chunks_context_keyword_idx').using('gin', messageSearchVector(table.content)),
]);

export const retrievalLogs = pgTable('retrieval_logs', {
  id: uuid().primaryKey().defaultRandom(),
  messageId: uuid('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }).unique(),
  retrievedItems: jsonb('retrieved_items').$type<RetrievalSource[]>().notNull().default([]),
  scores: jsonb().$type<number[]>().notNull().default([]),
  summary: jsonb().$type<RetrievalSummary>(),
  retrievalMethod: retrievalMethod('retrieval_method').notNull().default('exact'),
  durationMs: integer('duration_ms').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check('retrieval_logs_duration_check', sql`${table.durationMs} >= 0`),
]);

export const settings = pgTable('settings', {
  id: smallint().primaryKey().default(1),
  llmModel: text('llm_model').notNull().default('qwen3.5:9b-q4_K_M'),
  embeddingModel: text('embedding_model').notNull().default('qwen3-embedding:0.6b'),
  contextLength: integer('context_length').notNull().default(4096),
  temperature: real().notNull().default(0.3),
  maxOutputTokens: integer('max_output_tokens').notNull().default(1024),
  memoryEnabled: boolean('memory_enabled').notNull().default(true),
  autoMemoryEnabled: boolean('auto_memory_enabled').notNull().default(false),
  retrievalMethod: retrievalMethod('retrieval_method').notNull().default('exact'),
  retrievalTopK: integer('retrieval_top_k').notNull().default(5),
  similarityThreshold: real('similarity_threshold').notNull().default(0.45),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check('settings_single_row_check', sql`${table.id} = 1`),
  check('settings_token_budget_check', sql`${table.maxOutputTokens} > 0 AND ${table.contextLength} > ${table.maxOutputTokens}`),
  check('settings_temperature_check', sql`${table.temperature} BETWEEN 0 AND 2`),
  check('settings_retrieval_top_k_check', sql`${table.retrievalTopK} > 0`),
  check('settings_similarity_range_check', sql`${table.similarityThreshold} BETWEEN -1 AND 1`),
  check('settings_vector_retrieval_check', sql`${table.retrievalMethod}::text IN ('exact', 'hybrid')`),
]);
