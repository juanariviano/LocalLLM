import 'server-only';
import { sql } from 'drizzle-orm';
import { retrievalLogs } from '../db/schema';

export function redactSource(kind: 'memory' | 'knowledge' | 'history', id: string) {
  const key = { memory: 'id', knowledge: 'documentId', history: 'conversationId' }[kind];
  return {
    entries: sql`(
      SELECT jsonb_agg(CASE WHEN entry->>(${key}::text) = ${id} AND entry->>'kind' = ${kind}
        THEN jsonb_set(entry - 'title', '{content}', 'null'::jsonb) ELSE entry END ORDER BY ord)
      FROM jsonb_array_elements(${retrievalLogs.retrievedItems}) WITH ORDINALITY AS entries(entry, ord)
    )`,
    hasSource: sql`${retrievalLogs.retrievedItems} @> ${JSON.stringify([{ [key]: id, kind }])}::jsonb`,
  };
}
