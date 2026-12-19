import 'server-only';
import { and, cosineDistance, desc, eq, gte, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { embedText } from '../ai/embeddings';
import { getDatabase } from '../db';
import { memoryContentKey } from '../db/memory-content-key';
import { conversations, memories, memorySuggestions, messages, retrievalLogs, settings } from '../db/schema';
import { redactSource } from '../retrieval/redaction';
import { retrievalInstruction } from '../retrieval/contracts';
import { maxMemoryLength, type createMemoryInput, type Memory, type MemoryFields, type MemorySearchMode, type mergeMemoryInput, type mutateMemoryInput } from './contracts';

const pageSize = 24;
const revision = sql<string>`"memories".xmin::text`;
const duplicateMessage = 'Memory dengan isi yang sama sudah ada. Cek daftar aktif dan arsip.';
const outdatedMessage = 'Memory sudah berubah atau dihapus. Muat ulang daftar sebelum mencoba lagi.';

export class MemoryError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export async function listMemories({ query, category, archived, offset, mode }: {
  query: string; category?: string; archived: boolean; offset: number; mode: MemorySearchMode;
}, signal?: AbortSignal) {
  const db = getDatabase();
  const baseFilter = and(eq(memories.isActive, !archived), category ? eq(memories.category, category) : undefined);
  let score: SQL<number> | undefined;
  let queryFilter: SQL | undefined;

  if (query && mode === 'semantic') {
    const eligible = and(baseFilter, eq(memories.isConfirmed, true), isNotNull(memories.embedding));
    const [available] = await db.select({ id: memories.id }).from(memories).where(eligible).limit(1);
    if (!available) return { memories: [], nextOffset: null };

    const [preferences] = await db.select({ model: settings.embeddingModel, threshold: settings.similarityThreshold })
      .from(settings).where(eq(settings.id, 1));
    if (!preferences) throw new MemoryError('Pengaturan pencarian semantik belum tersedia.', 503);
    const vector = await embedText(preferences.model, retrievalInstruction + query, signal).catch(() => {
      throw new MemoryError('Pencarian semantik tidak tersedia. Cek Ollama dan model embedding.', 503);
    });
    score = sql<number>`1 - (${cosineDistance(memories.embedding, vector.embedding)})`;
    queryFilter = and(eq(memories.isConfirmed, true), eq(memories.embeddingModel, vector.embeddingModel),
      isNotNull(memories.embedding), gte(score, preferences.threshold));
  } else if (query) {
    queryFilter = sql`strpos(lower(${memories.content}), lower(${query})) > 0`;
  }

  const rows = await db.select({
    id: memories.id, content: memories.content, category: memories.category, isActive: memories.isActive,
    importanceScore: memories.importanceScore, hasEmbedding: sql<boolean>`${memories.embedding} IS NOT NULL`,
    sourceConversationId: conversations.id, sourceConversationTitle: conversations.title,
    updatedAt: memories.updatedAt, revision, score: score ?? sql<null>`NULL`,
  }).from(memories)
    .leftJoin(messages, eq(messages.id, memories.sourceMessageId))
    .leftJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(baseFilter, queryFilter))
    .orderBy(...(score ? [desc(score)] : []), desc(memories.updatedAt), desc(memories.id)).offset(offset).limit(pageSize + 1);
  const entries: Memory[] = rows.slice(0, pageSize).map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
  return { memories: entries, nextOffset: rows.length > pageSize ? offset + pageSize : null };
}

export async function mergeMemories({ sources, ...fields }: z.infer<typeof mergeMemoryInput>, signal?: AbortSignal) {
  const db = getDatabase();
  const ids = sources.map(({ id }) => id);
  const vector = await prepareMemoryEmbedding(fields.content, signal);
  signal?.throwIfAborted();
  return db.transaction(async (tx) => {
    const current = await tx.select({
      id: memories.id, content: memories.content, revision, metadata: memories.metadata,
      hasEmbedding: sql<boolean>`${memories.embedding} IS NOT NULL`,
      sameContent: sql<boolean>`${memoryContentKey(memories.content)} = ${memoryContentKey(fields.content)}`,
    }).from(memories).where(and(inArray(memories.id, ids), eq(memories.isActive, true), eq(memories.isConfirmed, true)))
      .orderBy(memories.id).for('update');
    if (current.length !== sources.length || sources.some((source) => !current.some(
      (memory) => memory.id === source.id && memory.revision === source.revision,
    ))) throw new MemoryError(outdatedMessage, 409);

    const original = current.find((memory) => memory.sameContent);
    const archived = ids.filter((id) => id !== original?.id);
    const timestamp = new Date();
    let result: { id: string; hasEmbedding: boolean };
    if (original) {
      // Keep the existing vector if the selected content is unchanged and Ollama is unavailable.
      const embedding = vector.embedding || original.content !== fields.content ? vector : {};
      const previousSources = Array.isArray(original.metadata.mergedFrom) ? original.metadata.mergedFrom : [];
      await tx.update(memories).set({
        ...fields, ...embedding, updatedAt: timestamp,
        metadata: { ...original.metadata, mergedFrom: [...new Set([...previousSources, ...archived])] },
      }).where(eq(memories.id, original.id));
      result = { id: original.id, hasEmbedding: Boolean(vector.embedding || (original.content === fields.content && original.hasEmbedding)) };
    } else {
      const [saved] = await tx.insert(memories).values({
        ...fields, ...vector, isConfirmed: true, metadata: { mergedFrom: ids },
      }).onConflictDoNothing().returning({ id: memories.id });
      if (!saved) throw new MemoryError(duplicateMessage, 409);
      result = { id: saved.id, hasEmbedding: vector.embedding !== null };
    }
    await tx.update(memories).set({ isActive: false, updatedAt: timestamp }).where(inArray(memories.id, archived));
    return result;
  });
}

export async function prepareMemoryEmbedding(content: string, signal?: AbortSignal) {
  const [preferences] = await getDatabase().select({ model: settings.embeddingModel }).from(settings).where(eq(settings.id, 1));
  if (!preferences) return { embedding: null, embeddingModel: null };
  return embedText(preferences.model, content, signal).catch(() => ({ embedding: null, embeddingModel: null }));
}

export async function createMemory(input: z.infer<typeof createMemoryInput>) {
  const db = getDatabase();
  const sourceMessageId = 'sourceMessageId' in input ? input.sourceMessageId : null;
  let values: MemoryFields;
  if ('sourceMessageId' in input) {
    const [source] = await db.select({ content: messages.content }).from(messages)
      .where(and(eq(messages.id, input.sourceMessageId), eq(messages.role, 'user'), eq(messages.status, 'completed')));
    if (!source) throw new MemoryError('Pesan pengguna tidak ditemukan.', 404);
    const content = source.content.trim();
    if (!content || content.length > maxMemoryLength) {
      throw new MemoryError('Panjang pesan ini tidak bisa disimpan sebagai memory.', 422);
    }
    values = { content, category: 'general', importanceScore: 0.5 };
  } else {
    values = input;
  }

  const vector = await prepareMemoryEmbedding(values.content);
  const [saved] = await db.insert(memories).values({
    ...values, ...vector, sourceMessageId, sourceType: sourceMessageId ? 'message' : 'manual', isConfirmed: true,
  }).onConflictDoNothing().returning({ id: memories.id });
  if (!saved) throw new MemoryError(duplicateMessage, 409);
  return { id: saved.id, hasEmbedding: vector.embedding !== null };
}

export async function mutateMemory(id: string, input: z.infer<typeof mutateMemoryInput>) {
  const db = getDatabase();
  const match = and(eq(memories.id, id), eq(revision, input.revision));
  let values: Partial<typeof memories.$inferInsert> = {};

  if (input.action === 'archive') {
    values = { isActive: input.isActive };
  } else {
    const [current] = await db.select({ content: memories.content }).from(memories).where(match);
    if (!current) throw new MemoryError(outdatedMessage, 409);
    if (input.action === 'embed') {
      values = await prepareMemoryEmbedding(current.content);
      if (!values.embedding) throw new MemoryError('Embedding belum bisa dibuat. Cek Ollama dan model embedding.', 503);
    } else {
      const { content, category, importanceScore } = input;
      const vector = content === current.content ? {} : await prepareMemoryEmbedding(content);
      values = { content, category, importanceScore, ...vector };
    }
  }

  try {
    const [result] = await db.update(memories).set({ ...values, updatedAt: new Date() }).where(match)
      .returning({ id: memories.id, hasEmbedding: sql<boolean>`${memories.embedding} IS NOT NULL` });
    if (!result) throw new MemoryError(outdatedMessage, 409);
    return result;
  } catch (error) {
    if (error instanceof Error && (error.cause as { constraint?: string } | undefined)?.constraint === 'memories_normalized_content_idx') {
      throw new MemoryError(duplicateMessage, 409);
    }
    throw error;
  }
}

export async function deleteMemory(id: string, expectedRevision: string) {
  await getDatabase().transaction(async (tx) => {
    const [deleted] = await tx.delete(memories)
      .where(and(eq(memories.id, id), eq(revision, expectedRevision)))
      .returning({ content: memories.content, sourceMessageId: memories.sourceMessageId });
    if (!deleted) throw new MemoryError(outdatedMessage, 409);

    if (deleted.sourceMessageId) {
      await tx.update(messages).set({ metadata: sql`jsonb_set(${messages.metadata}, '{skipMemoryExtraction}', 'true'::jsonb)` })
        .where(and(eq(messages.id, deleted.sourceMessageId), eq(messages.role, 'user')));
    }
    await tx.update(memorySuggestions).set({ status: 'dismissed', content: '' }).where(and(eq(memorySuggestions.status, 'pending'),
      eq(memoryContentKey(memorySuggestions.content), memoryContentKey(deleted.content))));

    const redaction = redactSource('memory', id);
    await tx.update(retrievalLogs).set({ retrievedItems: redaction.entries }).where(redaction.hasSource);
  });
}
