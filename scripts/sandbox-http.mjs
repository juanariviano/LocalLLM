import assert from 'node:assert/strict';

export function api(path, { body, method = body ? 'POST' : 'GET', signal = AbortSignal.timeout(160_000) } = {}) {
  const base = process.env.SANDBOX_APP_URL;
  assert.ok(base, 'Start the app through scripts/local-sandbox.sh.');
  return fetch(base + path, {
    method, signal, redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function json(path, options) {
  const response = await api(path, options);
  assert.ok(response.ok, path + ' returned ' + response.status + ': ' + (response.ok ? '' : await response.text()));
  return response.status === 204 ? undefined : response.json();
}

export async function* events(response) {
  assert.ok(response.ok, 'Chat request returned ' + response.status + ': ' + (response.ok ? '' : await response.text()));
  assert.match(response.headers.get('content-type'), /application\/x-ndjson/);
  let pending = '';
  for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
    pending += text;
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
  }
  if (pending.trim()) yield JSON.parse(pending);
}

export async function chat(body) {
  const startedAt = performance.now();
  let conversation;
  let reply;
  let ttftMs;
  for await (const event of events(await api('/api/chat', { body }))) {
    if (event.type === 'started') conversation = event.conversation;
    if (event.type === 'delta') ttftMs ??= performance.now() - startedAt;
    if (event.type === 'finished') {
      reply = event.reply;
      conversation = event.conversation ?? conversation;
    }
    assert.notEqual(event.type, 'error', event.error);
  }
  assert.ok(conversation && reply && ttftMs !== undefined, 'Expected a complete chat stream');
  return { conversation, reply, ttftMs, endToEndMs: performance.now() - startedAt };
}
