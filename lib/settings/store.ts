import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getChatModel, listChatModels } from '../ai/models';
import { getDatabase } from '../db';
import { embeddingDimensions, messages, settings } from '../db/schema';
import { readHealth } from '../health';
import type { Preferences, RuntimeMetrics, SettingsInput, SettingsPage } from './contracts';

const revision = sql<string>`"settings".xmin::text`;
const fields = {
  revision, llmModel: settings.llmModel, embeddingModel: settings.embeddingModel,
  contextLength: settings.contextLength, maxOutputTokens: settings.maxOutputTokens, temperature: settings.temperature,
  memoryEnabled: settings.memoryEnabled, autoMemoryEnabled: settings.autoMemoryEnabled,
  retrievalMethod: settings.retrievalMethod, retrievalTopK: settings.retrievalTopK, similarityThreshold: settings.similarityThreshold,
};
const metrics = z.object({
  durationMs: z.number().nonnegative().optional(), tokensPerSecond: z.number().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
});

export class SettingsError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

function presentation(row: Omit<Preferences, 'retrievalMethod'> & { retrievalMethod: 'exact' | 'history' | 'hybrid' }): Preferences {
  return {
    ...row,
    retrievalMethod: row.retrievalMethod === 'hybrid' ? 'hybrid' : 'exact',
    temperature: Number(row.temperature.toPrecision(7)),
    similarityThreshold: Number(row.similarityThreshold.toPrecision(7)),
  };
}

async function readPreferences() {
  const [row] = await getDatabase().select(fields).from(settings).where(eq(settings.id, 1));
  return row ? presentation(row) : null;
}

async function readMetrics(): Promise<RuntimeMetrics | null> {
  const [row] = await getDatabase().select({ model: messages.model, date: messages.createdAt, metadata: messages.metadata })
    .from(messages).where(and(eq(messages.role, 'assistant'), eq(messages.status, 'completed'), sql`${messages.metadata} ? 'durationMs'`))
    .orderBy(desc(messages.createdAt), desc(messages.id)).limit(1);
  if (!row) return null;
  const parsed = metrics.safeParse(row.metadata);
  return parsed.success ? { model: row.model, generatedAt: row.date.toISOString(), ...parsed.data } : null;
}

export async function readSettings(): Promise<SettingsPage> {
  const [preferences, latest, chatModels, services] = await Promise.all([
    readPreferences().catch(() => null), readMetrics().catch(() => null), listChatModels().catch(() => []), readHealth(),
  ]);
  return { preferences, metrics: latest, chatModels, services, embeddingDimensions };
}

export async function updateSettings(input: SettingsInput) {
  const current = await readPreferences();
  const changed = 'Pengaturan sudah berubah. Muat ulang halaman sebelum menyimpan lagi.';
  if (!current || current.revision !== input.revision) throw new SettingsError(changed, 409);

  if (input.llmModel !== current.llmModel || input.contextLength !== current.contextLength) {
    const selection = await getChatModel(input.llmModel).catch(() => {
      throw new SettingsError('Ollama belum bisa memeriksa model dan context window.', 503);
    });
    if (!selection) throw new SettingsError('Pilih model chat yang terpasang secara lokal.', 422);
    if (selection.maxContext !== null && input.contextLength > selection.maxContext) {
      throw new SettingsError(`Context window model ini maksimal ${selection.maxContext} token.`, 422);
    }
  }

  const { revision: expected, ...values } = input;
  const [row] = await getDatabase().update(settings).set({ ...values, updatedAt: new Date() })
    .where(and(eq(settings.id, 1), eq(revision, expected))).returning(fields);
  if (!row) throw new SettingsError(changed, 409);
  return presentation(row);
}
