import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { api, chat, events, json } from '../sandbox-http.mjs';

const review = (action, extra) => json('/api/memories/review', { body: { action, ...extra } });
const conversation = (id) => json('/api/conversations/' + id);
const replyFrom = async (id, replyId) => (await conversation(id)).messages.find(message => message.id === replyId);

test('client cancellation persists partial content and releases the conversation', async () => {
  const abort = new AbortController();
  let started;
  try {
    const response = await api('/api/chat', { body: { content: 'Hold this answer open', useMemory: false }, signal: abort.signal });
    for await (const event of events(response)) {
      if (event.type === 'started') started = event;
      if (event.type === 'delta') { abort.abort(); break; }
    }
  } finally {
    abort.abort();
  }
  assert.ok(started);
  let saved;
  for (let attempt = 0; attempt < 40; attempt++) {
    saved = await replyFrom(started.conversation.id, started.reply.id);
    if (saved.status !== 'streaming') break;
    await delay(100);
  }
  assert.equal(saved.status, 'stopped');
  assert.equal(saved.content, 'Partial answer');
  assert.equal((await conversation(started.conversation.id)).conversation.title, 'Percakapan baru');
  const next = await chat({ conversationId: started.conversation.id, content: 'Next message', useMemory: false });
  assert.equal(next.reply.status, 'completed');
  assert.equal(next.conversation.title, 'I do not know');
});

test('the first completed answer sets a short conversation title', async () => {
  const { conversation: titled, reply } = await chat({ content: 'Tolong jelaskan topik tadi.', useMemory: false });
  const { id, title } = titled;
  assert.equal(title, 'Presiden Indonesia - Joko Widodo');
  assert.equal((await conversation(id)).conversation.title, title);

  const regenerated = await chat({ conversationId: id, regenerateReplyId: reply.id, useMemory: false });
  assert.equal(regenerated.conversation.title, title);

  const followUp = await chat({ conversationId: id, content: 'Topik lain', useMemory: false });
  assert.equal(followUp.conversation.title, title);

  await json('/api/conversations/' + id, { method: 'PATCH', body: { title: 'Judul pilihan saya' } });
  const later = await chat({ conversationId: id, content: 'Pertanyaan berikutnya', useMemory: false });
  assert.equal(later.conversation.title, 'Judul pilihan saya');
});

test('a failed extraction retries once, rejects fabricated quotes and saves on approval', async () => {
  const content = 'I always use a Midnight Plum editor theme.';
  await review('configure', { enabled: true });
  await chat({ content, useMemory: false });
  const first = await api('/api/memories/review', { body: { action: 'process' } });
  assert.equal(first.status, 503);
  assert.equal((await json('/api/memories/review')).queuedCount, 1);
  assert.deepEqual(await review('process'), { processed: true, suggestionCount: 1 });
  const queue = await json('/api/memories/review');
  assert.equal(queue.queuedCount, 0);
  assert.equal(queue.suggestions.length, 1);
  assert.equal(queue.suggestions[0].content, content);
  const before = await json('/api/memories');
  assert.ok(before.memories.every(memory => memory.content !== content));
  assert.deepEqual(await review('approve', { id: queue.suggestions[0].id }), { approved: true, hasEmbedding: true });
  const after = await json('/api/memories');
  assert.ok(after.memories.some(memory => memory.content === content));
  await review('configure', { enabled: false });
});

test('hybrid finds an exact identifier outside vector results; deleting its source preserves citation ID', async () => {
  const { id } = await json('/api/knowledge', { body: {
    title: 'Notifier playbook', content: 'ACX-449 belongs to the Violet worker.', category: 'Runbook', source: 'Synthetic fixture',
  } });
  const question = 'Who handles ACX-449?';
  const exact = await chat({ content: question });
  assert.equal(exact.reply.retrieval.method, 'exact');
  assert.equal(exact.reply.retrieval.status, 'empty');
  await json('/api/conversations/' + exact.conversation.id, { method: 'DELETE' });

  const { preferences } = await json('/api/settings');
  const hybridSettings = await json('/api/settings', { method: 'PATCH', body: { ...preferences, retrievalMethod: 'hybrid' } });
  assert.equal(hybridSettings.retrievalMethod, 'hybrid');
  // Clients that omit the new field must preserve the selected mode.
  const { retrievalMethod: _method, ...oldClient } = hybridSettings;
  assert.equal((await json('/api/settings', { method: 'PATCH', body: oldClient })).retrievalMethod, 'hybrid');
  const hybrid = await chat({ content: question });
  assert.equal(hybrid.reply.retrieval.method, 'hybrid');
  assert.match(hybrid.reply.content, /Violet worker \[S1\]/);
  assert.equal(hybrid.reply.retrieval.items[0].documentId, id);
  assert.equal(hybrid.reply.retrieval.items[0].citationId, 'S1');

  const saved = await replyFrom(hybrid.conversation.id, hybrid.reply.id);
  assert.deepEqual(saved.retrieval, hybrid.reply.retrieval);
  const { revision } = await json('/api/knowledge/' + id);
  await json('/api/knowledge/' + id, { method: 'DELETE', body: { revision } });
  const redacted = await replyFrom(hybrid.conversation.id, hybrid.reply.id);
  assert.equal(redacted.content, saved.content);
  assert.equal(redacted.retrieval.items[0].content, null);
  assert.equal(redacted.retrieval.items[0].title ?? null, null);
  assert.equal(redacted.retrieval.items[0].citationId, 'S1');
});
