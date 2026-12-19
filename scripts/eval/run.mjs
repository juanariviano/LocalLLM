import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpus, platform } from 'node:os';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chat, json } from '../sandbox-http.mjs';
import { cases, documents, evaluateAnswer, memories } from './fixtures.mjs';

const { values } = parseArgs({ options: {
  mode: { type: 'string', multiple: true }, case: { type: 'string', multiple: true }, out: { type: 'string' }, rescore: { type: 'string' },
} });
const datasetDigest = createHash('sha256').update(JSON.stringify([documents, memories, cases])).digest('hex').slice(0, 12);
const modes = values.mode ?? ['off', 'exact', 'hybrid'];
const selected = values.case ? cases.filter(({ id }) => values.case.includes(id)) : cases;
assert.ok(modes.length && new Set(modes).size === modes.length && modes.every(mode => ['off', 'exact', 'hybrid'].includes(mode)));
assert.ok(selected.length && (!values.case || selected.length === new Set(values.case).size), 'Unrecognized eval case ID');
const modelSettings = { temperature: 0, maxOutputTokens: 128, retrievalTopK: 5, similarityThreshold: 0.45, memoryEnabled: true };

async function saveSettings(mode) {
  const { preferences } = await json('/api/settings');
  return json('/api/settings', { method: 'PATCH', body: {
    ...preferences, ...modelSettings, retrievalMethod: mode === 'off' ? 'exact' : mode,
  } });
}

async function seed() {
  const keys = new Map();
  for (const { key, ...body } of documents) {
    const { id } = await json('/api/knowledge', { body: { ...body, category: 'Benchmark', source: 'Synthetic fixture' } });
    keys.set(id, key);
  }
  for (const { key, ...body } of memories) {
    const { id, hasEmbedding } = await json('/api/memories', { body: { ...body, importanceScore: 0.7 } });
    assert.ok(hasEmbedding, 'Could not embed fixture ' + key);
    keys.set(id, key);
  }
  return keys;
}

const proportion = (rows, predicate) => rows.length ? rows.filter(predicate).length / rows.length : null;
const percentile = (rows, stat) => rows.length ? Math.round(rows.map(row => row[stat]).sort((a, b) => a - b)[Math.ceil(rows.length * 0.95) - 1]) : null;
function metrics(rows) {
  const answerable = rows.filter(row => row.expectedSources.length > 0);
  const unknown = rows.filter(row => row.expectedSources.length === 0);
  return {
    cases: rows.length,
    recallAt5: answerable.length ? answerable.reduce((sum, row) => sum + row.recall, 0) / answerable.length : null,
    answerAccuracy: proportion(answerable, row => row.correct),
    abstentionAccuracy: proportion(unknown, row => row.correct),
    correctWithSourceCitation: proportion(answerable, row => row.correct && row.expectedSources.every(source => row.citedSources.includes(source))),
    invalidCitationRate: proportion(rows, row => row.invalidCitations.length > 0),
    ttftP95Ms: percentile(rows, 'ttftMs'),
    endToEndP95Ms: percentile(rows, 'endToEndMs'),
    retrievalP95Ms: percentile(rows, 'retrievalMs'),
  };
}

async function runBenchmark() {
  const installedResponse = await fetch(new URL('/api/tags', process.env.OLLAMA_BASE_URL));
  assert.ok(installedResponse.ok, 'Could not read Ollama model digests');
  const { models } = await installedResponse.json();
  const health = await json('/api/health');
  const keys = await seed();
  const settings = await saveSettings(modes[0]);
  const report = {
    datasetDigest,
    machine: { platform: platform(), cpu: cpus()[0]?.model },
    versions: { ollama: health.ollamaVersion, postgresVector: health.vectorVersion },
    models: [settings.llmModel, settings.embeddingModel].map(name => ({ name, digest: models.find(model => model.name === name)?.digest })),
    settings: { ...modelSettings, contextLength: settings.contextLength },
    modes: Object.fromEntries(modes.map(mode => [mode, { aggregate: null, slices: {}, results: [] }])),
  };

  let currentMode = modes[0];
  for (const [index, test] of selected.entries()) {
    // Rotate modes to spread warm-up and model reload costs across the comparison.
    const start = index % modes.length;
    for (const mode of [...modes.slice(start), ...modes.slice(0, start)]) {
      if (mode !== currentMode) { await saveSettings(mode); currentMode = mode; }
      const { conversation, reply, ttftMs, endToEndMs } = await chat({ content: test.question, useMemory: mode !== 'off' });
      try {
        assert.equal(reply.status, 'completed', 'Incomplete answer for ' + test.id);
        assert.ok(reply.retrieval && reply.retrieval.status !== 'unavailable', 'Retrieval unavailable for ' + test.id);
        assert.equal(reply.retrieval.status === 'disabled', mode === 'off');
        assert.equal(reply.retrieval.method, mode === 'off' ? 'exact' : mode);
        const citations = [...new Set(reply.content.match(/\[S[1-9]\d*\]/g)?.map(id => id.slice(1, -1)) ?? [])];
        const sources = reply.retrieval.items.map(item => ({
          id: item.citationId, key: keys.get(item.documentId ?? item.id) ?? item.kind, score: item.score,
        }));
        const retrieved = new Set(sources.slice(0, 5).map(item => item.key));
        const row = {
          id: test.id, language: test.language, group: test.group, question: test.question,
          expectedSources: test.sources, expectedAnswers: test.accepted, answer: reply.content,
          correct: evaluateAnswer(test, reply.content), sources,
          recall: test.sources.length ? test.sources.filter(key => retrieved.has(key)).length / test.sources.length : null,
          citedSources: sources.filter(item => citations.includes(item.id)).map(item => item.key),
          invalidCitations: citations.filter(id => !sources.some(item => item.id === id)),
          ttftMs: Math.round(ttftMs), endToEndMs: Math.round(endToEndMs), retrievalMs: reply.retrieval.durationMs,
        };
        report.modes[mode].results.push(row);
        console.error(test.id + ' · ' + mode + ' · ' + (row.correct ? 'correct' : 'miss') + ' · ' + row.endToEndMs + ' ms');
      } finally {
        // Prior evaluation prompts must not become context for subsequent cases.
        await json('/api/conversations/' + conversation.id, { method: 'DELETE' });
      }
    }
  }
  return report;
}

assert.ok(!values.rescore || (!values.mode && !values.case), 'Use --mode and --case only for live evaluation');
const report = values.rescore ? JSON.parse(await readFile(values.rescore, 'utf8')) : await runBenchmark();
assert.equal(report.datasetDigest, datasetDigest, 'Saved answers must use the current fixture dataset');
const testsById = new Map(cases.map(test => [test.id, test]));
for (const result of Object.values(report.modes)) {
  if (values.rescore) {
    for (const row of result.results) row.correct = evaluateAnswer(testsById.get(row.id), row.answer);
  }
  result.aggregate = metrics(result.results);
  for (const name of new Set(result.results.flatMap(({ language, group }) => [language, group]))) {
    result.slices[name] = metrics(result.results.filter(({ language, group }) => language === name || group === name));
  }
}
if (values.out) await writeFile(values.out, JSON.stringify(report, null, 2) + '\n');
console.table(Object.fromEntries(Object.entries(report.modes).map(([mode, { aggregate }]) => [mode, aggregate])));
