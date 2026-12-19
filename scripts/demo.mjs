import { createInterface } from 'node:readline/promises';
import { chat, json } from './sandbox-http.mjs';
import { cases, documents } from './eval/fixtures.mjs';

const { title, content } = documents.find(({ key }) => key === 'selasih');
const { question } = cases.find(({ id }) => id === 'selasih-1');
const { preferences } = await json('/api/settings');
await json('/api/settings', { method: 'PATCH', body: {
  ...preferences, retrievalMethod: 'exact', temperature: 0, maxOutputTokens: 128,
} });
await json('/api/knowledge', { body: { title, content, category: 'Demo', source: 'Synthetic fixture' } });

for (const [label, useMemory] of [['Retrieval off', false], ['Retrieval on', true]]) {
  const { conversation, reply } = await chat({ content: question, useMemory });
  const url = new URL('/?chat=' + conversation.id, process.env.SANDBOX_APP_URL);
  console.log(label + ' · ' + url.href + '\n' + reply.content + '\n');
}
const terminal = createInterface({ input: process.stdin, output: process.stdout });
try {
  await terminal.question('Press Enter to stop the demo and remove its temporary data. ');
} finally {
  terminal.close();
}
