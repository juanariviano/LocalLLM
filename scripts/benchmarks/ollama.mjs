const args = process.argv.slice(2);
const thinking = args.includes('--think');
const [model = 'qwen3.5:9b-q4_K_M', contextLengthArgument = '4096'] =
  args.filter((arg) => arg !== '--think');
const contextLength = Number(contextLengthArgument);
const baseUrl = 'http://127.0.0.1:11434';

const projectLookup = {
  type: 'function',
  function: {
    name: 'lookup_project',
    description: 'Find a project by its exact name.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  },
};

const cases = [
  {
    name: 'Indonesian reasoning',
    prompt: 'Anggaran penyimpanan 20 GB. Ada tiga cadangan, masing-masing 4 GB. Berapa sisa ruang? Jawab dalam bahasa Indonesia dan sertakan perhitungan singkat.',
  },
  {
    name: 'English TypeScript',
    prompt: 'Write a TypeScript function uniqueInOrder(values: readonly string[]): string[] that removes duplicates, preserves first-seen order, and leaves the input untouched. Explain its time complexity in one English sentence.',
  },
  {
    name: 'Structured tool call',
    prompt: 'Use the lookup_project tool to find the project named Orchid.',
    tools: [projectLookup],
  },
];

async function request(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(body ? 180_000 : 5_000),
  });
  const result = await response.json();
  if (!response.ok || result.error) {
    throw new Error(`${path}: ${result.error ?? `HTTP ${response.status}`}`);
  }
  return result;
}

function milliseconds(nanoseconds) {
  return Number.isFinite(nanoseconds) ? Math.round(nanoseconds / 1e6) : undefined;
}

function tokensPerSecond(count, nanoseconds) {
  if (!Number.isFinite(count) || !Number.isFinite(nanoseconds) || nanoseconds <= 0) {
    return undefined;
  }
  return Math.round(count * 1e10 / nanoseconds) / 10;
}

async function main() {
  if (!Number.isSafeInteger(contextLength) || contextLength < 1024) {
    throw new Error('Context length must be an integer of at least 1024 tokens.');
  }

  const { version } = await request('/api/version');
  const { models } = await request('/api/tags');
  const installed = models.find((entry) => entry.name === model || entry.model === model);
  if (!installed || installed.remote_host || installed.remote_model) {
    throw new Error(`${model} is not installed locally. See docs/local-setup.md for model setup.`);
  }

  console.log(JSON.stringify({
    ollamaVersion: version, model, digest: installed.digest, requestedContext: contextLength, thinking,
  }, null, 2));

  for (const testCase of cases) {
    const start = performance.now();
    const result = await request('/api/chat', {
      model,
      messages: [{ role: 'user', content: testCase.prompt }],
      tools: testCase.tools,
      stream: false,
      think: thinking,
      keep_alive: '2m',
      options: { num_ctx: contextLength, num_predict: thinking ? 1024 : 384, temperature: 0, seed: 42 },
    });

    const calls = result.message.tool_calls ?? [];
    const toolCallPassed = calls.length === 1 &&
      calls[0].function?.name === 'lookup_project' &&
      calls[0].function?.arguments?.name === 'Orchid';

    console.log(JSON.stringify({
      test: testCase.name,
      clientElapsedMs: Math.round(performance.now() - start),
      serverElapsedMs: milliseconds(result.total_duration),
      loadMs: milliseconds(result.load_duration),
      promptTokens: result.prompt_eval_count,
      cachedPromptTokens: result.prompt_eval_cached_count,
      promptEvalMs: milliseconds(result.prompt_eval_duration),
      generatedTokens: result.eval_count,
      generatedTokensPerSecond: tokensPerSecond(result.eval_count, result.eval_duration),
      finishReason: result.done_reason,
      response: result.message.content,
      toolCalls: testCase.tools ? calls : undefined,
      toolCallPassed: testCase.tools ? toolCallPassed : undefined,
    }, null, 2));

    if (testCase.tools && !toolCallPassed) process.exitCode = 1;
  }

  const running = await request('/api/ps');
  const loaded = running.models.find((entry) => entry.digest === installed.digest);
  if (loaded) {
    console.log(JSON.stringify({
      loadedModelBytes: loaded.size,
      gpuAllocationBytes: loaded.size_vram,
      allocatedContext: loaded.context_length,
    }, null, 2));
  }
}

main().catch((error) => {
  console.error(`Benchmark failed: ${error.message}`);
  if (error.cause?.code === 'ECONNREFUSED') {
    console.error('Start the local Ollama server on port 11434. See README.md.');
  }
  process.exitCode = 1;
});
