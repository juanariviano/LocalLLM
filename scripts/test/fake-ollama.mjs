import { createServer } from 'node:http';

const models = [
  { name: 'qwen3.5:9b-q4_K_M', digest: 'synthetic-chat' },
  { name: 'qwen3-embedding:0.6b', digest: 'synthetic-embedding' },
];
const failedOnce = new Set();
const base = new URL(process.env.OLLAMA_BASE_URL);

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

const server = createServer(async (req, res) => {
  if (req.url === '/api/version') return json(res, { version: 'test-double' });
  if (req.url === '/api/tags') return json(res, { models });
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks));
  if (req.url === '/api/show') {
    return json(res, { capabilities: [body.model.includes('embedding') ? 'embedding' : 'completion'], thinking: { values: [false] } });
  }
  if (req.url === '/api/embed') {
    const embeddings = body.input.map(text => {
      // The identifier query is intentionally orthogonal to every stored vector.
      const identifierQuery = text.startsWith('Instruct:') && text.includes('ACX-449');
      return [Number(!identifierQuery), Number(identifierQuery), ...Array(1022).fill(0)];
    });
    return json(res, { embeddings });
  }
  if (req.url !== '/api/chat') return json(res, { error: 'Unexpected route' }, 404);
  const message = body.messages.at(-1).content;
  if (!body.stream) {
    if (body.messages[0].content.startsWith('Write a short conversation title')) {
      if (message === 'Joko Widodo menjabat sebagai Presiden Indonesia.') {
        return json(res, { message: { content: '**Presiden Indonesia - Joko Widodo 2014–2024**' } });
      }
      return json(res, { error: 'Title generation unavailable' }, 503);
    }
    const { message: source } = JSON.parse(message);
    if (!failedOnce.has(source)) {
      failedOnce.add(source);
      return json(res, { error: 'Temporary extraction failure' }, 503);
    }
    return json(res, { message: { content: JSON.stringify({
      candidates: [
        { evidence: source, category: 'preference', importanceScore: 0.8 },
        { evidence: 'This sentence never occurred in the conversation.', category: 'preference', importanceScore: 0.9 },
      ],
    }) } });
  }

  const selected = body.messages[0].content.includes('"id":"S1"');
  const answer = message === 'Tolong jelaskan topik tadi.' ? 'Joko Widodo menjabat sebagai Presiden Indonesia.'
    : selected ? 'ACX-449 belongs to the Violet worker [S1]. Example [S99] or `[S1]`.' : 'I do not know.';
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  const emit = event => res.write(JSON.stringify(event) + '\n');
  if (message === 'Hold this answer open') {
    emit({ message: { content: 'Partial answer' }, done: false });
    const timeout = setTimeout(() => res.end(JSON.stringify({ done: true }) + '\n'), 12_000);
    res.once('close', () => clearTimeout(timeout));
    return;
  }
  emit({ message: { content: answer }, done: false });
  res.end(JSON.stringify({ done: true, done_reason: 'stop', eval_count: 10, total_duration: 100000 }) + '\n');
});
server.listen(Number(base.port), '127.0.0.1');
