import 'server-only';
import { z } from 'zod';
import { embeddingDimensions } from '../db/schema';
import { listLocalModels, ollamaUrl } from './models';

const embeddingResult = z.object({ embeddings: z.array(z.array(z.number()).length(embeddingDimensions)) });

export async function embedText(model: string, content: string, requestSignal?: AbortSignal) {
  const { embeddings, embeddingModel } = await embedTexts(model, [content], requestSignal);
  return { embedding: embeddings[0], embeddingModel };
}

export async function embedTexts(model: string, texts: string[], requestSignal?: AbortSignal) {
  const signal = (ms: number) => requestSignal
    ? AbortSignal.any([requestSignal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
  const models = await listLocalModels(signal(3000));
  const installed = models.find((entry) => entry.name === model);
  if (!installed?.digest) throw new Error('The embedding model is not installed locally');

  const response = await fetch(`${ollamaUrl}/api/embed`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: texts, truncate: false, keep_alive: 0, options: { num_ctx: 4096 } }),
    redirect: 'error', cache: 'no-store', signal: signal(texts.length > 1 ? 45_000 : 12_000),
  });
  if (!response.ok) throw new Error('Ollama could not generate an embedding');
  const { embeddings } = embeddingResult.parse(await response.json());
  if (embeddings.length !== texts.length || embeddings.some((vector) => vector.every((component) => component === 0))) {
    throw new Error('Ollama returned invalid embeddings');
  }
  return { embeddings, embeddingModel: `${model}@${installed.digest}` };
}
