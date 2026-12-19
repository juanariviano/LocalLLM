import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, lt, lte, or, sql } from 'drizzle-orm';
import { extractMemory } from '../ai/extract-memory';
import { getDatabase } from '../db';
import { memoryContentKey } from '../db/memory-content-key';
import { conversations, memories, memoryExtractionJobs, memorySuggestions, messages, settings } from '../db/schema';
import type { ReviewPage } from './review-contracts';
import { MemoryError, prepareMemoryEmbedding } from './store';

const maxAttempts = 3;
const pageSize = 24;
const leaseMs = 90_000;

function queueable(now: Date) {
  return and(lt(memoryExtractionJobs.attempts, maxAttempts), or(
    eq(memoryExtractionJobs.status, 'pending'), eq(memoryExtractionJobs.status, 'failed'),
    and(eq(memoryExtractionJobs.status, 'running'), lte(memoryExtractionJobs.leaseUntil, now)),
  ));
}

export async function readReview(offset: number): Promise<ReviewPage> {
  const db = getDatabase();
  const now = new Date();
  const [[preference], [counts], suggestions] = await Promise.all([
    db.select({ enabled: settings.autoMemoryEnabled }).from(settings).where(eq(settings.id, 1)),
    db.select({
      queuedCount: sql<number>`(count(*) FILTER (WHERE ${queueable(now)}))::integer`,
      runningCount: sql<number>`(count(*) FILTER (WHERE ${memoryExtractionJobs.status} = 'running' AND ${memoryExtractionJobs.leaseUntil} > ${now}))::integer`,
      failedCount: sql<number>`(count(*) FILTER (WHERE ${memoryExtractionJobs.status} = 'failed' OR (${memoryExtractionJobs.status} = 'running'
        AND ${memoryExtractionJobs.leaseUntil} <= ${now} AND ${memoryExtractionJobs.attempts} >= ${maxAttempts})))::integer`,
    }).from(memoryExtractionJobs),
    db.select({
      id: memorySuggestions.id, content: memorySuggestions.content, category: memorySuggestions.category,
      importanceScore: memorySuggestions.importanceScore, conversationId: conversations.id, conversationTitle: conversations.title,
    }).from(memorySuggestions).innerJoin(memoryExtractionJobs, eq(memorySuggestions.jobId, memoryExtractionJobs.id))
      .innerJoin(messages, eq(memoryExtractionJobs.sourceMessageId, messages.id))
      .innerJoin(conversations, eq(messages.conversationId, conversations.id))
      .where(eq(memorySuggestions.status, 'pending')).orderBy(desc(memorySuggestions.createdAt), desc(memorySuggestions.id))
      .offset(offset).limit(pageSize + 1),
  ]);
  return {
    enabled: preference?.enabled ?? false, ...counts,
    suggestions: suggestions.slice(0, pageSize), nextOffset: suggestions.length > pageSize ? offset + pageSize : null,
  };
}

export async function configureExtraction(enabled: boolean) {
  await getDatabase().update(settings).set({ autoMemoryEnabled: enabled, updatedAt: new Date() }).where(eq(settings.id, 1));
}

async function claimJob() {
  return getDatabase().transaction(async (tx) => {
    const [preferences] = await tx.select({ enabled: settings.autoMemoryEnabled, model: settings.llmModel }).from(settings).where(eq(settings.id, 1));
    if (!preferences?.enabled) throw new MemoryError('Aktifkan saran otomatis untuk memproses antrean.', 409);

    const now = new Date();
    await tx.update(memoryExtractionJobs).set({ status: 'failed', workerToken: null, leaseUntil: null, lastError: 'Lease expired' })
      .where(and(eq(memoryExtractionJobs.status, 'running'), lte(memoryExtractionJobs.leaseUntil, now), gte(memoryExtractionJobs.attempts, maxAttempts)));

    const [job] = await tx.select({ id: memoryExtractionJobs.id, sourceMessageId: memoryExtractionJobs.sourceMessageId })
      .from(memoryExtractionJobs).where(queueable(now)).orderBy(memoryExtractionJobs.createdAt, memoryExtractionJobs.id)
      .limit(1).for('update', { skipLocked: true });
    if (!job) return null;

    const token = randomUUID();
    await tx.update(memoryExtractionJobs).set({ status: 'running', workerToken: token, leaseUntil: new Date(now.getTime() + leaseMs),
      attempts: sql`${memoryExtractionJobs.attempts} + 1`, lastError: null }).where(eq(memoryExtractionJobs.id, job.id));
    return { ...job, token, model: preferences.model };
  });
}

export async function processExtraction(signal: AbortSignal) {
  const job = await claimJob();
  if (!job) return { processed: false, suggestionCount: 0 };
  const db = getDatabase();
  const owned = and(eq(memoryExtractionJobs.id, job.id), eq(memoryExtractionJobs.workerToken, job.token), eq(memoryExtractionJobs.status, 'running'));
  const sourceMessage = and(eq(messages.id, job.sourceMessageId), eq(messages.role, 'user'), eq(messages.status, 'completed'));

  try {
    const [source] = await db.select({ content: messages.content, metadata: messages.metadata }).from(messages).where(sourceMessage);
    const candidates = source && source.metadata.skipMemoryExtraction !== true && source.content.length >= 8
      ? await extractMemory(job.model, source.content, signal) : [];

    return await db.transaction(async (tx) => {
      const [current] = candidates.length
        ? await tx.select({ metadata: messages.metadata }).from(messages).where(sourceMessage).for('update') : [];
      const [completed] = await tx.update(memoryExtractionJobs).set({ status: 'completed', workerToken: null, leaseUntil: null })
        .where(owned).returning({ id: memoryExtractionJobs.id });
      if (!completed) return { processed: false, suggestionCount: 0 };
      if (!current || current.metadata.skipMemoryExtraction === true) return { processed: true, suggestionCount: 0 };
      let suggestionCount = 0;
      for (const candidate of candidates) {
        const [duplicate] = await tx.select({ id: memories.id }).from(memories)
          .where(eq(memoryContentKey(memories.content), memoryContentKey(candidate.content))).limit(1);
        if (duplicate) continue;
        const inserted = await tx.insert(memorySuggestions).values({ ...candidate, jobId: job.id })
          .onConflictDoNothing().returning({ id: memorySuggestions.id });
        suggestionCount += inserted.length;
      }
      return { processed: true, suggestionCount };
    });
  } catch {
    await db.update(memoryExtractionJobs).set({ status: 'failed', workerToken: null, leaseUntil: null, lastError: 'Extraction interrupted or unavailable' })
      .where(owned);
    throw new MemoryError('Ekstraksi gagal. Cek Ollama lalu coba proses antrean lagi.', 503);
  }
}

export async function decideSuggestion(id: string, approve: boolean, signal: AbortSignal) {
  const db = getDatabase();
  const pending = and(eq(memorySuggestions.id, id), eq(memorySuggestions.status, 'pending'));
  const unavailable = 'Saran ini sudah ditinjau atau dihapus.';
  if (!approve) {
    const [dismissed] = await db.update(memorySuggestions).set({ status: 'dismissed', content: '' }).where(pending).returning({ id: memorySuggestions.id });
    if (!dismissed) throw new MemoryError(unavailable, 409);
    return { approved: false, hasEmbedding: false };
  }

  const [suggestion] = await db.select({
    content: memorySuggestions.content, category: memorySuggestions.category,
    importanceScore: memorySuggestions.importanceScore, sourceMessageId: memoryExtractionJobs.sourceMessageId,
  }).from(memorySuggestions).innerJoin(memoryExtractionJobs, eq(memorySuggestions.jobId, memoryExtractionJobs.id)).where(pending);
  if (!suggestion) throw new MemoryError(unavailable, 409);
  const vector = await prepareMemoryEmbedding(suggestion.content, signal);
  signal.throwIfAborted();

  return db.transaction(async (tx) => {
    const [saved] = await tx.insert(memories).values({
      ...suggestion, ...vector, sourceType: 'message', extractionMethod: 'automatic', isConfirmed: true,
    }).onConflictDoNothing().returning({ id: memories.id });
    if (!saved) throw new MemoryError('Isi saran sudah tersimpan dalam memory aktif atau arsip.', 409);
    const [reviewed] = await tx.update(memorySuggestions).set({ status: 'approved', content: '' }).where(pending).returning({ id: memorySuggestions.id });
    if (!reviewed) throw new MemoryError(unavailable, 409);
    return { approved: true, hasEmbedding: vector.embedding !== null };
  });
}
