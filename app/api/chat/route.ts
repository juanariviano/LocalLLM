import { z } from 'zod';
import { getChatModel, ollamaUrl } from '../../../lib/ai/models';
import { maxPromptLength, type ChatEvent } from '../../../lib/chat/contracts';
import { hasJsonBody, isLocalRequest } from '../../../lib/local-request';
import { readNdjson } from '../../../lib/chat/ndjson';
import { ChatError, finishChat, startChat } from '../../../lib/chat/store';
import { summarizeConversationTitle } from '../../../lib/chat/title';
import { buildChatContext } from '../../../lib/retrieval/context';
import type { RetrievalReport } from '../../../lib/retrieval/contracts';
import { retrieveContext } from '../../../lib/retrieval/search';

export const runtime = 'nodejs';

const turnOptions = z.object({ useMemory: z.boolean().default(true), model: z.string().trim().min(1).max(255).optional() });
const input = z.union([
  turnOptions.extend({ conversationId: z.uuid(), regenerateReplyId: z.uuid() }),
  turnOptions.extend({ content: z.string().trim().min(1).max(maxPromptLength), conversationId: z.uuid().optional(),
    regenerateReplyId: z.never().optional() }),
]);
const ollamaEvent = z.object({
  error: z.string().optional(),
  message: z.object({ content: z.string() }).optional(),
  done: z.boolean().optional(),
  done_reason: z.string().optional(),
  eval_count: z.number().optional(),
  eval_duration: z.number().optional(),
  total_duration: z.number().optional(),
});

export async function POST(request: Request) {
  if (!isLocalRequest(request)) {
    return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  }
  if (!hasJsonBody(request)) {
    return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
  }
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Pesan atau ID percakapan tidak valid.' }, { status: 400 });
  const { useMemory, model: modelName } = parsed.data;

  let selectedModel: Awaited<ReturnType<typeof getChatModel>> = null;
  if (modelName) {
    try {
      selectedModel = await getChatModel(modelName);
    } catch {
      return Response.json({ error: 'Model tidak bisa diperiksa. Cek Ollama dan coba lagi.' }, { status: 503 });
    }
    if (!selectedModel) return Response.json({ error: 'Model chat ini tidak terpasang di Ollama lokal.' }, { status: 422 });
  }

  let turn: Awaited<ReturnType<typeof startChat>>;
  try {
    request.signal.throwIfAborted();
    turn = await startChat('content' in parsed.data
      ? { content: parsed.data.content, conversationId: parsed.data.conversationId }
      : { conversationId: parsed.data.conversationId, regenerateReplyId: parsed.data.regenerateReplyId }, selectedModel ?? undefined);
  } catch (error) {
    const message = error instanceof ChatError ? error.message : 'Pesan tidak bisa disimpan. Cek status PostgreSQL.';
    return Response.json({ error: message }, { status: error instanceof ChatError ? error.status : 503 });
  }

  const encoder = new TextEncoder();
  const abortUpstream = new AbortController();
  const signal = AbortSignal.any([request.signal, abortUpstream.signal, AbortSignal.timeout(150_000)]);
  let cancelled = false;
  let completion: Promise<void>;

  async function streamReply(controller: ReadableStreamDefaultController<Uint8Array>) {
    const send = (event: ChatEvent) => {
      if (!cancelled && !request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
    };

    const { conversation, prompt, reply, preferences, recent, contextBudget, regenerating, titlePending } = turn;
    send({ type: 'started', conversation, prompt, reply });
    let content = '';
    let status: 'completed' | 'failed' | 'stopped' = 'failed';
    let metadata: Record<string, unknown> = {};
    let retrieval: RetrievalReport | undefined;
    let title: string | undefined;

    try {
      const model = selectedModel ?? await getChatModel(preferences.llmModel);
      if (!model) throw new Error('The selected chat model is not installed locally');
      const matches = await retrieveContext(prompt.content, preferences, preferences.memoryEnabled && useMemory, signal, conversation.id);
      const { context, report } = buildChatContext(prompt.content, recent, contextBudget, matches);
      const response = await fetch(`${ollamaUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model.name, messages: context, stream: true, think: model.think, keep_alive: '2m',
          options: { num_ctx: preferences.contextLength, num_predict: preferences.maxOutputTokens, temperature: preferences.temperature },
        }),
        cache: 'no-store', redirect: 'error', signal,
      });
      if (!response.ok || !response.body) throw new Error('Ollama did not return a response stream');
      retrieval = report;

      for await (const item of readNdjson(response.body)) {
        const event = ollamaEvent.parse(item);
        if (event.error) throw new Error('Ollama reported a streaming error');
        const delta = event.message?.content;
        if (delta) {
          content += delta;
          send({ type: 'delta', content: delta });
        }
        if (event.done) {
          const elapsed = event.eval_duration;
          metadata = {
            finishReason: event.done_reason,
            outputTokens: event.eval_count,
            durationMs: event.total_duration === undefined ? undefined : Math.round(event.total_duration / 1e6),
            tokensPerSecond: elapsed && event.eval_count !== undefined ? event.eval_count * 1e9 / elapsed : undefined,
          };
          if (content.trim()) status = 'completed';
          break;
        }
      }
      if (status === 'completed' && titlePending) {
        title = await summarizeConversationTitle(content, model, preferences.contextLength, signal);
      }
    } catch {
      if (request.signal.aborted || abortUpstream.signal.aborted) status = 'stopped';
    }

    try {
      const saved = await finishChat(reply.id, content, status, metadata, retrieval, regenerating, title);
      send({ type: 'finished', ...saved });
    } catch {
      send({ type: 'error', error: 'Respons tidak bisa disimpan ke PostgreSQL.' });
    } finally {
      if (!cancelled) controller.close();
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      completion = streamReply(controller);
      return completion;
    },
    cancel() {
      cancelled = true;
      abortUpstream.abort();
      return completion;
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
