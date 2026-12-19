import 'server-only';
import { cosineDistance, sql } from 'drizzle-orm';
import { embedText } from '../ai/embeddings';
import { getDatabase } from '../db';
import { messageSearchVector } from '../db/message-search-vector';
import { knowledge, knowledgeChunks, memories, type settings } from '../db/schema';
import { retrievalInstruction, type RetrievalReport } from './contracts';
import { contextKeywordQuery, explicitlyRequestsHistory, historyQuery, searchHistory } from './history';

const confirmedMemory = sql`${memories.isActive} AND ${memories.isConfirmed}`;
const eligibleMemory = sql`${confirmedMemory} AND ${memories.embedding} IS NOT NULL`;
type Candidate = RetrievalReport['items'][number];
type SearchBase = Omit<RetrievalReport, 'status'> & { threshold: number };
type CandidateRow = {
  id: string; kind: 'memory' | 'knowledge'; category: string; content: string; score: number;
  document_id: string | null; title: string | null; candidate_count: number;
};

function formatCandidates(rows: CandidateRow[]) {
  return rows.flatMap<Candidate>(({ id, kind, category, content, score, document_id, title }) => {
    const source = { id, category, content, score };
    if (kind === 'memory') return [{ ...source, kind }];
    return document_id ? [{ ...source, kind, documentId: document_id, title }] : [];
  });
}

export async function retrieveContext(
  query: string,
  preferences: typeof settings.$inferSelect,
  enabled: boolean,
  signal: AbortSignal,
  conversationId: string,
): Promise<RetrievalReport> {
  const topK = Math.min(preferences.retrievalTopK, 20);
  const threshold = preferences.similarityThreshold;
  const method = preferences.retrievalMethod === 'hybrid' ? 'hybrid' : 'exact';
  const base: SearchBase = { method, durationMs: 0, candidateCount: 0, items: [], topK, threshold };
  if (!enabled) return { ...base, status: 'disabled' };

  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const explicit = explicitlyRequestsHistory(query);
  const textQuery = historyQuery(query, explicit);
  let history: RetrievalReport | undefined;

  async function searchEarlierChats(): Promise<RetrievalReport | undefined> {
    if (!textQuery || signal.aborted) return;
    const historyTopK = Math.min(topK, 4);
    const result = await searchHistory(textQuery, historyTopK, 0, conversationId).catch(() => null);
    if (!result) return;
    return {
      method: 'history', status: result.results.length ? 'used' : 'empty',
      topK: historyTopK, threshold: null, candidateCount: result.candidateCount, durationMs: elapsed(),
      items: result.results.map(({ id, conversationId, title, snippet, score }) => ({
        id, conversationId, title, kind: 'history', category: 'chat', content: snippet, score,
      })),
    };
  }

  if (explicit) {
    history = await searchEarlierChats();
    if (history?.items.length) return history;
  }

  const matches = method === 'hybrid'
    ? await searchHybrid(query, preferences.embeddingModel, base, signal)
    : await searchExact(query, preferences.embeddingModel, base, signal);
  if (matches.items.length) return { ...matches, durationMs: elapsed() };
  if (!explicit) history = await searchEarlierChats();
  if (history && (history.items.length || explicit)) return { ...history, durationMs: elapsed() };
  return { ...matches, durationMs: elapsed() };
}

async function searchExact(
  query: string, model: string, base: SearchBase,
  signal: AbortSignal,
): Promise<RetrievalReport> {
  try {
    const db = getDatabase();
    const { rows: [availability] } = await db.execute<{ available: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM ${memories} WHERE ${eligibleMemory})
        OR EXISTS (SELECT 1 FROM ${knowledgeChunks}) AS available
    `);
    if (!availability.available) return { ...base, status: 'empty' };

    const { embedding, embeddingModel } = await embedText(model, retrievalInstruction + query, signal);
    const { rows } = await db.execute<CandidateRow>(sql`
      WITH ranked_sources AS (
        SELECT ${memories.id} AS id, 'memory' AS kind, ${memories.category} AS category, ${memories.content} AS content,
          NULL::uuid AS document_id, NULL::text AS title, 1 - (${cosineDistance(memories.embedding, embedding)}) AS score
        FROM ${memories} WHERE ${eligibleMemory} AND ${memories.embeddingModel} = ${embeddingModel}
        UNION ALL
        SELECT ${knowledgeChunks.id}, 'knowledge', ${knowledge.category}, ${knowledgeChunks.content},
          ${knowledge.id}, ${knowledge.title}, 1 - (${cosineDistance(knowledgeChunks.embedding, embedding)})
        FROM ${knowledgeChunks} JOIN ${knowledge} ON ${knowledgeChunks.knowledgeId} = ${knowledge.id}
        WHERE ${knowledgeChunks.embeddingModel} = ${embeddingModel}
      )
      SELECT *, (count(*) over ())::integer AS candidate_count FROM ranked_sources
      ORDER BY score DESC NULLS LAST, kind, id LIMIT ${base.topK}
    `);

    const items = formatCandidates(rows.filter(({ score }) => Number.isFinite(score) && score >= base.threshold));
    return {
      ...base, status: items.length ? 'used' : 'empty',
      candidateCount: rows[0]?.candidate_count ?? 0, items,
    };
  } catch {
    return { ...base, status: 'unavailable' };
  }
}

async function searchKeyword(query: string, limit: number) {
  const keywords = contextKeywordQuery(query);
  if (!keywords) return [];
  const memoryVector = messageSearchVector(memories.content);
  const chunkVector = messageSearchVector(knowledgeChunks.content);
  const { rows } = await getDatabase().execute<CandidateRow>(sql`
    WITH search_term AS (SELECT websearch_to_tsquery('simple'::regconfig, ${keywords}) AS term),
    lexical_sources AS (
      SELECT ${memories.id} AS id, 'memory' AS kind, ${memories.category} AS category, ${memories.content} AS content,
        NULL::uuid AS document_id, NULL::text AS title, ts_rank_cd(${memoryVector}, term, 32) AS score
      FROM ${memories} CROSS JOIN search_term
      WHERE ${confirmedMemory} AND ${memoryVector} @@ term
      UNION ALL
      SELECT ${knowledgeChunks.id}, 'knowledge', ${knowledge.category}, ${knowledgeChunks.content},
        ${knowledge.id}, ${knowledge.title}, ts_rank_cd(${chunkVector}, term, 32)
      FROM ${knowledgeChunks} JOIN ${knowledge} ON ${knowledgeChunks.knowledgeId} = ${knowledge.id}
      CROSS JOIN search_term WHERE ${chunkVector} @@ term
    )
    SELECT * FROM lexical_sources ORDER BY score DESC, kind, id LIMIT ${limit}
  `);
  return formatCandidates(rows);
}

async function searchHybrid(query: string, model: string, base: SearchBase, signal: AbortSignal): Promise<RetrievalReport> {
  const shortlistSize = Math.max(base.topK * 4, 20);
  const [semantic, lexical] = await Promise.all([
    searchExact(query, model, { ...base, topK: shortlistSize }, signal),
    searchKeyword(query, shortlistSize).catch(() => null),
  ]);
  const fused = new Map<string, Candidate>();
  // Reciprocal rank fusion avoids comparing incompatible cosine and text scores.
  for (const list of [semantic.items, lexical ?? []]) {
    for (const [index, source] of list.entries()) {
      const key = `${source.kind}:${source.id}`;
      const score = (fused.get(key)?.score ?? 0) + 1 / (20 + index + 1);
      fused.set(key, { ...source, score });
    }
  }
  const items = [...fused.values()].sort((left, right) => right.score - left.score).slice(0, base.topK);
  const unavailable = semantic.status === 'unavailable' || lexical === null;
  return {
    ...base, items, candidateCount: fused.size,
    status: items.length ? 'used' : unavailable ? 'unavailable' : 'empty',
  };
}
