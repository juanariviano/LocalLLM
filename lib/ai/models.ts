import 'server-only';
import { z } from 'zod';

const localOllamaUrl = z.url({ protocol: /^http$/, hostname: /^127\.0\.0\.1$/ }).transform((value, ctx) => {
  const url = new URL(value);
  if (url.pathname !== '/' || url.username || url.password || url.search || url.hash) {
    ctx.addIssue({ code: 'custom', message: 'OLLAMA_BASE_URL must be a loopback HTTP origin.' });
    return z.NEVER;
  }
  return url.origin;
});

export const ollamaUrl = localOllamaUrl.parse(process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434');
const localModels = z.object({ models: z.array(z.object({
  name: z.string(), digest: z.string(), remote_host: z.string().nullish(), remote_model: z.string().nullish(),
})) });
const modelInfo = z.object({
  capabilities: z.array(z.string()), model_info: z.record(z.string(), z.unknown()).optional(),
  thinking: z.object({ values: z.array(z.union([z.boolean(), z.string()])) }).optional(),
});

export async function listLocalModels(signal: AbortSignal = AbortSignal.timeout(3000)) {
  const response = await fetch(`${ollamaUrl}/api/tags`, { cache: 'no-store', redirect: 'error', signal });
  if (!response.ok) throw new Error('Local Ollama models are unavailable');
  const { models } = localModels.parse(await response.json());
  return models.filter((model) => !model.remote_host && !model.remote_model);
}

async function inspectModel(name: string) {
  const response = await fetch(`${ollamaUrl}/api/show`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name }),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error('Ollama model details are unavailable');
  const { capabilities, model_info, thinking } = modelInfo.parse(await response.json());
  const architecture = model_info?.['general.architecture'];
  const context = typeof architecture === 'string' ? model_info?.[`${architecture}.context_length`] : undefined;
  const levels = thinking?.values ?? [];
  const think = levels.includes(false) ? false : levels.includes('low') ? 'low' : undefined;
  return { name, capabilities, think, maxContext: typeof context === 'number' && Number.isSafeInteger(context) && context > 0 ? context : null };
}

export async function listChatModels() {
  const models = await listLocalModels();
  const inspected = await Promise.allSettled(models.map(({ name }) => inspectModel(name)));
  return inspected.flatMap((result) => result.status === 'fulfilled' && result.value.capabilities.includes('completion')
    ? [{ name: result.value.name, maxContext: result.value.maxContext }] : []);
}

export async function getChatModel(name: string) {
  const installed = await listLocalModels();
  if (!installed.some((model) => model.name === name)) return null;
  const info = await inspectModel(name);
  return info.capabilities.includes('completion') ? info : null;
}
