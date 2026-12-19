import 'server-only';
import { sql } from 'drizzle-orm';
import { getDatabase } from '../db';
import { messageSearchVector } from '../db/message-search-vector';
import { conversations, messages } from '../db/schema';

const snippetBytes = 500;
const ignoredWords = new Set(`apa apakah bagaimana berapa kapan kenapa mana siapa saya aku kamu kita ini itu yang dan atau dengan dari untuk tentang sebelumnya dahulu dulu tadi chat percakapan lama riwayat cari carikan temukan bisa pernah ingat sebutkan jelaskan tolong apa saja adalah were where when what can could would should previous earlier old thread threads chats chat history conversations conversation please find about the this that from your have mine which how our and for tell recall remember`.split(' '));

export function explicitlyRequestsHistory(query: string) {
  return /\b(?:chat (?:lama|sebelumnya|dulu)|percakapan (?:lama|sebelumnya|dulu)|riwayat (?:chat|percakapan)|(?:old|previous|earlier) (?:chat|conversation)s?|chat history)\b/i.test(query);
}

export function historyQuery(prompt: string, explicit: boolean) {
  const quoted = explicit ? prompt.match(/"([^"\n]{2,120})"|“([^”\n]{2,120})”/) : null;
  const phrase = quoted?.[1] ?? quoted?.[2];
  if (phrase) return `"${phrase}"`;

  return queryTerms(prompt).filter((word) => !ignoredWords.has(word)).slice(0, 8)
    .map((word) => `"${word}"`).join(explicit ? ' OR ' : ' ');
}

const keywordStopWords = new Set(`answer jawab give return nama name pakai use used uses does do did only satu one says according which make refers using terkait cocok sebut jawabannya answer yang this since after from among can data tersedia unknown`.split(' '));

function queryTerms(prompt: string) {
  const tokens = prompt.toLowerCase().match(/[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*/gu) ?? [];
  return [...new Set(tokens.filter((word) => word.length >= 3))];
}

export function contextKeywordQuery(prompt: string) {
  return queryTerms(prompt).filter((word) => !ignoredWords.has(word) && !keywordStopWords.has(word))
    .slice(0, 12).map((word) => `"${word}"`).join(' OR ');
}

function verbatimSnippet(content: string, query: string) {
  const bytes = Buffer.from(content);
  if (bytes.length <= snippetBytes) return content;

  // Search ranks results in PostgreSQL. Read the excerpt from the original text so codes and punctuation are intact.
  const terms = (query.match(/"[^"\n]+"|[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*/gu) ?? [])
    .map((term) => term.replace(/^"|"$/g, ''))
    .filter((term) => term.toLowerCase() !== 'or')
    .sort((a, b) => b.length - a.length);
  const match = terms.map((term) => {
    const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return content.search(new RegExp(literal, 'iu'));
  }).find((index) => index >= 0) ?? 0;

  const anchor = Buffer.byteLength(content.slice(0, match));
  const windowBytes = snippetBytes - 8;
  let start = Math.max(0, Math.min(anchor - 120, bytes.length - windowBytes));
  let end = start + windowBytes;
  while ((bytes[start] & 0xc0) === 0x80) start += 1;
  while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end -= 1;
  return `${start ? '… ' : ''}${bytes.subarray(start, end).toString('utf8')}${end < bytes.length ? ' …' : ''}`;
}

export async function searchHistory(query: string, limit: number, offset: number, excludingConversation?: string) {
  const vector = messageSearchVector(messages.content);
  const contextOnly = excludingConversation ? sql`AND ${messages.role} = 'user'
    AND ${messages.conversationId} <> ${excludingConversation}
    AND coalesce(${messages.metadata}->>'skipMemoryExtraction', 'false') <> 'true'` : sql``;
  const { rows } = await getDatabase().execute<{
    id: string; conversation_id: string; title: string; role: 'user' | 'assistant'; created_at_iso: string;
    content: string; score: number; candidate_count: number;
  }>(sql`
    WITH search_term AS (SELECT websearch_to_tsquery('simple'::regconfig, ${query}) AS term)
    SELECT ${messages.id} AS id, ${messages.conversationId} AS conversation_id, ${conversations.title} AS title,
      ${messages.role} AS role, ${messages.content} AS content,
      to_char(${messages.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at_iso,
      ts_rank_cd(${vector}, search_term.term, 32) AS score, (count(*) over ())::integer AS candidate_count
    FROM ${messages} JOIN ${conversations} ON ${messages.conversationId} = ${conversations.id}
    CROSS JOIN search_term
    WHERE ${messages.status} = 'completed' AND ${messages.role} IN ('user', 'assistant')
      AND querytree(search_term.term) NOT IN ('T', '') AND ${vector} @@ search_term.term ${contextOnly}
    ORDER BY score DESC, ${messages.createdAt} DESC, ${messages.id} DESC
    LIMIT ${limit} OFFSET ${offset}
  `);

  return {
    candidateCount: rows[0]?.candidate_count ?? 0,
    results: rows.map((row) => ({
      id: row.id, conversationId: row.conversation_id, title: row.title, role: row.role,
      createdAt: row.created_at_iso, snippet: verbatimSnippet(row.content, query), score: row.score,
    })),
  };
}
