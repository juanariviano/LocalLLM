import 'server-only';
import { and, desc, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import { getDatabase } from '../db';
import { conversations, knowledge, memories, memoryExtractionJobs, messages, retrievalLogs, settings } from '../db/schema';
import { systemMessage } from '../retrieval/context';
import type { RetrievalReport } from '../retrieval/contracts';
import { redactSource } from '../retrieval/redaction';
import type { ChatMessage, ChatTurnInput, Conversation, HistoryPage } from './contracts';

const conversationPageSize = 24;
const messagePageSize = 40;
const staleStreamMs = 180_000;

export class ChatError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

function formatConversation(row: typeof conversations.$inferSelect): Conversation {
  return { id: row.id, title: row.title, updatedAt: row.updatedAt.toISOString() };
}

function formatMessage(row: typeof messages.$inferSelect, retrieval?: RetrievalReport): ChatMessage {
  const { id, role, content, model, status, createdAt, replyToMessageId } = row;
  return { id, role, content, model, status, replyToMessageId, createdAt: createdAt.toISOString(), retrieval };
}

function formatRetrieval(log: typeof retrievalLogs.$inferSelect | null): RetrievalReport | undefined {
  if (!log?.summary) return;
  return {
    ...log.summary, method: log.retrievalMethod, durationMs: log.durationMs,
    items: log.retrievedItems.flatMap((item, index) => Number.isFinite(log.scores[index]) ? [{ ...item, score: log.scores[index] }] : []),
  };
}

export async function listConversations(offset: number) {
  const db = getDatabase();
  const [rows, [preferences]] = await Promise.all([
    db.select().from(conversations).orderBy(desc(conversations.updatedAt), desc(conversations.id))
      .offset(offset).limit(conversationPageSize + 1),
    db.select({ model: settings.llmModel, contextEnabled: settings.memoryEnabled }).from(settings).where(eq(settings.id, 1)),
  ]);
  return {
    conversations: rows.slice(0, conversationPageSize).map(formatConversation),
    nextOffset: rows.length > conversationPageSize ? offset + conversationPageSize : null,
    model: preferences?.model ?? null,
    contextEnabled: preferences?.contextEnabled ?? false,
  };
}

export async function readConversation(id: string, before?: string): Promise<HistoryPage> {
  const db = getDatabase();
  const [conversation] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conversation) throw new ChatError('Percakapan tidak ditemukan.', 404);

  const earlier = before ? sql`(${messages.createdAt}, ${messages.id}) < (
    SELECT created_at, id FROM messages WHERE conversation_id = ${id} AND id = ${before}
  )` : undefined;
  const rows = await db.select({ message: messages, retrieval: retrievalLogs }).from(messages)
    .leftJoin(retrievalLogs, eq(retrievalLogs.messageId, messages.id))
    .where(and(eq(messages.conversationId, id), ne(messages.status, 'superseded'), earlier))
    .orderBy(desc(messages.createdAt), desc(messages.id)).limit(messagePageSize + 1);
  const page = rows.slice(0, messagePageSize);
  return {
    conversation: formatConversation(conversation),
    messages: page.reverse().map(({ message, retrieval }) => formatMessage(message, formatRetrieval(retrieval))),
    before: rows.length > messagePageSize ? page[0].message.id : null,
  };
}

export async function renameConversation(id: string, title: string) {
  const [updated] = await getDatabase().update(conversations).set({ title, titlePending: false, updatedAt: new Date() })
    .where(eq(conversations.id, id)).returning();
  if (!updated) throw new ChatError('Percakapan tidak ditemukan.', 404);
  return formatConversation(updated);
}

export async function deleteConversation(id: string) {
  await getDatabase().transaction(async (tx) => {
    const [conversation] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, id)).for('update');
    if (!conversation) throw new ChatError('Percakapan tidak ditemukan.', 404);
    const [streaming] = await tx.select({ id: messages.id }).from(messages).where(and(
      eq(messages.conversationId, id), eq(messages.status, 'streaming'),
      gte(messages.createdAt, new Date(Date.now() - staleStreamMs)),
    )).limit(1);
    if (streaming) throw new ChatError('Hentikan respons yang masih berjalan sebelum menghapus percakapan.', 409);
    await tx.delete(conversations).where(eq(conversations.id, id));
    const redaction = redactSource('history', id);
    await tx.update(retrievalLogs).set({ retrievedItems: redaction.entries }).where(redaction.hasSource);
  });
}

export async function startChat(input: ChatTurnInput, model?: { name: string; maxContext: number | null }) {
  return getDatabase().transaction(async (tx) => {
    const [preferences] = await tx.select().from(settings).where(eq(settings.id, 1));
    if (!preferences) throw new ChatError('Pengaturan chat belum tersedia.', 503);
    if (model?.maxContext && preferences.contextLength > model.maxContext) {
      throw new ChatError(`Model ini mendukung hingga ${model.maxContext} token konteks. Sesuaikan panjang konteks di Pengaturan.`, 422);
    }

    const regenerating = 'regenerateReplyId' in input;
    let [conversation] = input.conversationId
      ? await tx.select().from(conversations).where(eq(conversations.id, input.conversationId)).for('update')
      : await tx.insert(conversations).values({ title: 'Percakapan baru', titlePending: true })
        .returning();
    if (!conversation) throw new ChatError('Percakapan tidak ditemukan.', 404);

    const activeReply = and(eq(messages.conversationId, conversation.id), eq(messages.status, 'streaming'));
    await tx.update(messages).set({ status: 'failed' })
      .where(and(activeReply, lt(messages.createdAt, new Date(Date.now() - staleStreamMs))));
    if ((await tx.select({ id: messages.id }).from(messages).where(activeReply).limit(1)).length) {
      throw new ChatError('Percakapan ini masih menghasilkan respons.', 409);
    }

    let prompt: typeof messages.$inferSelect | undefined;
    let content = '';
    if (regenerating) {
      const [latest] = await tx.select().from(messages).where(and(eq(messages.conversationId, conversation.id), eq(messages.role, 'user')))
        .orderBy(desc(messages.createdAt), desc(messages.id)).limit(1);
      const [selected] = await tx.select({ promptId: messages.replyToMessageId }).from(messages).where(and(
        eq(messages.id, input.regenerateReplyId), eq(messages.conversationId, conversation.id), eq(messages.role, 'assistant'), ne(messages.status, 'superseded'),
      ));
      if (!latest || selected?.promptId !== latest.id) throw new ChatError('Pilih jawaban terbaru di percakapan ini.', 409);
      prompt = latest;
      content = latest.content;
    } else {
      content = input.content;
    }

    // Byte length gives a conservative budget for prompts in different languages.
    const contextBudget = preferences.contextLength - preferences.maxOutputTokens - 256
      - Buffer.byteLength(systemMessage) - Buffer.byteLength(content) - 64;
    if (contextBudget < 0) throw new ChatError('Pesan terlalu panjang untuk context window saat ini.', 422);

    const earlier = prompt ? sql`(${messages.createdAt}, ${messages.id}) < (
      SELECT created_at, id FROM messages WHERE id = ${prompt.id}
    )` : undefined;
    const recent = await tx.select({ role: messages.role, content: messages.content }).from(messages)
      .where(and(eq(messages.conversationId, conversation.id), eq(messages.status, 'completed'),
        inArray(messages.role, ['user', 'assistant']), ne(messages.content, ''), earlier))
      .orderBy(desc(messages.createdAt), desc(messages.id)).limit(16);
    if (!prompt) [prompt] = await tx.insert(messages).values({ conversationId: conversation.id, role: 'user', content }).returning();
    const [reply] = await tx.insert(messages).values({
      conversationId: conversation.id, role: 'assistant', content: '', model: model?.name ?? preferences.llmModel,
      replyToMessageId: prompt.id, status: 'streaming', createdAt: new Date(regenerating ? Date.now() : prompt.createdAt.getTime() + 1),
    }).returning();
    [conversation] = await tx.update(conversations).set({ updatedAt: reply.createdAt })
      .where(eq(conversations.id, conversation.id)).returning();

    return {
      conversation: formatConversation(conversation), prompt: formatMessage(prompt), reply: formatMessage(reply),
      preferences, recent, contextBudget, regenerating, titlePending: conversation.titlePending,
    };
  });
}

export async function finishChat(
  id: string, content: string, status: 'completed' | 'failed' | 'stopped',
  metadata: Record<string, unknown>, report: RetrievalReport | undefined, regenerating: boolean, title?: string,
) {
  return getDatabase().transaction(async (tx) => {
    const [reply] = await tx.update(messages).set({ content, status, metadata })
      .where(and(eq(messages.id, id), eq(messages.status, 'streaming'))).returning();
    if (!reply) throw new Error('The assistant message is no longer streaming');
    const [updatedConversation] = status === 'completed' && title ? await tx.update(conversations)
      .set({ title, titlePending: false })
      .where(and(eq(conversations.id, reply.conversationId), eq(conversations.titlePending, true))).returning() : [];
    const conversation = updatedConversation ? formatConversation(updatedConversation) : undefined;
    const promptId = reply.replyToMessageId;
    const replaced = status === 'completed' && regenerating && promptId ? await tx.update(messages).set({ status: 'superseded' })
      .where(and(eq(messages.conversationId, reply.conversationId), eq(messages.replyToMessageId, promptId),
        eq(messages.role, 'assistant'), inArray(messages.status, ['completed', 'failed', 'stopped']), ne(messages.id, id)))
      .returning({ id: messages.id }) : [];
    const superseded = replaced.map(({ id }) => id);
    if (status === 'completed' && !regenerating && promptId) {
      const [preferences] = await tx.select({ enabled: settings.autoMemoryEnabled }).from(settings).where(eq(settings.id, 1));
      if (preferences?.enabled) {
        const [source] = await tx.select({ metadata: messages.metadata }).from(messages)
          .where(and(eq(messages.id, promptId), eq(messages.conversationId, reply.conversationId), eq(messages.role, 'user'))).for('update');
        if (source && source.metadata.skipMemoryExtraction !== true) {
          await tx.insert(memoryExtractionJobs).values({ sourceMessageId: promptId }).onConflictDoNothing();
        }
      }
    }
    if (!report) return { reply: formatMessage(reply), superseded, conversation };

    const { items, method, durationMs, ...summary } = report;
    const memoryIds = items.flatMap((item) => item.kind === 'memory' ? [item.id] : []);
    const documentIds = items.flatMap((item) => item.kind === 'knowledge' ? [item.documentId] : []);
    const historyIds = items.flatMap((item) => item.kind === 'history' ? [item.conversationId] : []);
    const existingMemories = memoryIds.length ? await tx.update(memories)
      .set({ accessCount: sql`${memories.accessCount} + 1`, lastAccessedAt: new Date() })
      .where(inArray(memories.id, memoryIds))
      .returning({ id: memories.id }) : [];
    const existingDocuments = documentIds.length ? await tx.select({ id: knowledge.id }).from(knowledge)
      .where(inArray(knowledge.id, documentIds)).orderBy(knowledge.id).for('key share') : [];
    const existingHistory = historyIds.length ? await tx.select({ id: conversations.id }).from(conversations)
      .where(inArray(conversations.id, historyIds)).orderBy(conversations.id).for('key share') : [];
    const knownMemories = new Set(existingMemories.map(({ id }) => id));
    const knownDocuments = new Set(existingDocuments.map(({ id }) => id));
    const knownHistory = new Set(existingHistory.map(({ id }) => id));
    const savedItems = items.map((item) => {
      if (item.kind === 'memory') return knownMemories.has(item.id) ? item : { ...item, content: null };
      if (item.kind === 'history') return knownHistory.has(item.conversationId) ? item : { ...item, content: null, title: null };
      return knownDocuments.has(item.documentId) ? item : { ...item, content: null, title: null };
    });
    await tx.insert(retrievalLogs).values({
      messageId: id, retrievalMethod: method, durationMs, summary,
      retrievedItems: savedItems.map(({ score, ...source }) => source),
      scores: savedItems.map(({ score }) => score),
    });
    return { reply: formatMessage(reply, { ...report, items: savedItems }), superseded, conversation };
  });
}
