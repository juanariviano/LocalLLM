import 'server-only';
import { and, cosineDistance, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { embedText, embedTexts } from '../ai/embeddings';
import { getDatabase } from '../db';
import { knowledge, knowledgeChunks, retrievalLogs, settings } from '../db/schema';
import { retrievalInstruction } from '../retrieval/contracts';
import { redactSource } from '../retrieval/redaction';
import type { editKnowledgeInput, KnowledgeDocument, KnowledgeFields, KnowledgeSummary } from './contracts';
import { chunkDocument } from './chunks';

const pageSize = 20;
const revision = sql<string>`"knowledge".xmin::text`;
const stale = 'Dokumen sudah berubah atau dihapus. Muat ulang daftar sebelum mencoba lagi.';
const details = {
  id: knowledge.id, title: knowledge.title, category: knowledge.category, source: knowledge.source, revision,
  preview: sql<string>`left(${knowledge.content}, 280)`,
  chunkCount: sql<number>`(select count(*)::integer from "knowledge_chunks" where "knowledge_id" = "knowledge"."id")`,
};

export class KnowledgeError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

async function embeddingSettings() {
  const [preferences] = await getDatabase().select({ model: settings.embeddingModel, threshold: settings.similarityThreshold })
    .from(settings).where(eq(settings.id, 1));
  if (!preferences) throw new KnowledgeError('Pengaturan embedding belum tersedia.', 503);
  return preferences;
}

export async function listKnowledge(query: string, category: string, semantic: boolean, offset: number, signal: AbortSignal) {
  const db = getDatabase();
  const categoryFilter = category ? sql`lower(${knowledge.category}) = lower(${category})` : undefined;
  let rows: KnowledgeSummary[];

  if (semantic && query) {
    const preferences = await embeddingSettings();
    const { embedding, embeddingModel } = await embedText(preferences.model, retrievalInstruction + query, signal)
      .catch(() => { throw new KnowledgeError('Pencarian semantik tidak tersedia. Cek Ollama dan model embedding.', 503); });
    const score = sql<number>`max(1 - (${cosineDistance(knowledgeChunks.embedding, embedding)}))`;
    rows = await db.select({ ...details, score }).from(knowledge)
      .innerJoin(knowledgeChunks, eq(knowledgeChunks.knowledgeId, knowledge.id))
      .where(and(categoryFilter, eq(knowledgeChunks.embeddingModel, embeddingModel)))
      .groupBy(knowledge.id).having(sql`${score} >= ${preferences.threshold}`)
      .orderBy(desc(score), desc(knowledge.updatedAt), desc(knowledge.id)).offset(offset).limit(pageSize + 1);
  } else {
    const matches = query ? sql`(
      strpos(lower(${knowledge.title}), lower(${query})) > 0 OR
      strpos(lower(${knowledge.content}), lower(${query})) > 0 OR
      strpos(lower(coalesce(${knowledge.source}, '')), lower(${query})) > 0
    )` : undefined;
    rows = await db.select({ ...details, score: sql<null>`NULL` }).from(knowledge)
      .where(and(categoryFilter, matches)).orderBy(desc(knowledge.updatedAt), desc(knowledge.id))
      .offset(offset).limit(pageSize + 1);
  }

  return { documents: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null };
}

export async function readKnowledge(id: string): Promise<KnowledgeDocument> {
  const [document] = await getDatabase().select({
    id: knowledge.id, title: knowledge.title, content: knowledge.content,
    category: knowledge.category, source: knowledge.source, revision,
  }).from(knowledge).where(eq(knowledge.id, id));
  if (!document) throw new KnowledgeError('Dokumen tidak ditemukan.', 404);
  return { ...document, source: document.source ?? '' };
}

async function prepareChunks({ title, content }: KnowledgeFields, signal: AbortSignal) {
  const chunks = chunkDocument(content);
  const preferences = await embeddingSettings();
  const { embeddings, embeddingModel } = await embedTexts(preferences.model, chunks.map((chunk) => `${title}\n\n${chunk}`), signal)
    .catch(() => { throw new KnowledgeError('Embedding dokumen gagal. Cek Ollama lalu coba simpan lagi.', 503); });
  return chunks.map((content, chunkIndex) => ({ content, chunkIndex, embedding: embeddings[chunkIndex], embeddingModel }));
}

export async function createKnowledge(fields: KnowledgeFields, signal: AbortSignal) {
  const chunks = await prepareChunks(fields, signal);
  signal.throwIfAborted();
  return getDatabase().transaction(async (tx) => {
    const [document] = await tx.insert(knowledge).values({ ...fields, source: fields.source || null }).returning({ id: knowledge.id });
    await tx.insert(knowledgeChunks).values(chunks.map((chunk) => ({ ...chunk, knowledgeId: document.id })));
    return { id: document.id, chunkCount: chunks.length };
  });
}

export async function updateKnowledge(id: string, input: z.infer<typeof editKnowledgeInput>, signal: AbortSignal) {
  const current = await readKnowledge(id);
  if (current.revision !== input.revision) throw new KnowledgeError(stale, 409);
  const { revision: expected, reembed, ...fields } = input;
  const chunks = reembed || current.content !== fields.content || current.title !== fields.title
    ? await prepareChunks(fields, signal) : null;
  signal.throwIfAborted();
  return getDatabase().transaction(async (tx) => {
    const [updated] = await tx.update(knowledge).set({ ...fields, source: fields.source || null, updatedAt: new Date() })
      .where(and(eq(knowledge.id, id), eq(revision, expected))).returning({ id: knowledge.id });
    if (!updated) throw new KnowledgeError(stale, 409);
    if (chunks) {
      await tx.delete(knowledgeChunks).where(eq(knowledgeChunks.knowledgeId, id));
      await tx.insert(knowledgeChunks).values(chunks.map((chunk) => ({ ...chunk, knowledgeId: id })));
    }
    return { id };
  });
}

export async function deleteKnowledge(id: string, expected: string) {
  await getDatabase().transaction(async (tx) => {
    const [deleted] = await tx.delete(knowledge).where(and(eq(knowledge.id, id), eq(revision, expected))).returning({ id: knowledge.id });
    if (!deleted) throw new KnowledgeError(stale, 409);
    const redaction = redactSource('knowledge', id);
    await tx.update(retrievalLogs).set({ retrievedItems: redaction.entries }).where(redaction.hasSource);
  });
}
