import { z } from 'zod';
import { vectorRetrievalMethods } from '../retrieval/contracts';

export const settingsInput = z.object({
  revision: z.string().regex(/^\d+$/),
  llmModel: z.string().trim().min(1).max(200),
  contextLength: z.number().int().min(1024).max(2147483647),
  maxOutputTokens: z.number().int().positive(),
  temperature: z.number().min(0).max(2),
  memoryEnabled: z.boolean(),
  autoMemoryEnabled: z.boolean(),
  retrievalMethod: z.enum(vectorRetrievalMethods).optional(),
  retrievalTopK: z.number().int().min(1).max(20),
  similarityThreshold: z.number().min(-1).max(1),
}).refine((value) => value.contextLength - value.maxOutputTokens >= 512, {
  path: ['maxOutputTokens'], message: 'Sisakan minimal 512 token untuk instruksi dan pesan.',
});

export type SettingsInput = z.infer<typeof settingsInput>;
export type Preferences = SettingsInput & { embeddingModel: string; retrievalMethod: typeof vectorRetrievalMethods[number] };
export type RuntimeMetrics = {
  model: string | null;
  generatedAt: string;
  durationMs?: number;
  tokensPerSecond?: number;
  outputTokens?: number;
};
export type SettingsPage = {
  preferences: Preferences | null;
  services: { postgres: boolean; vectorVersion: string | null; ollamaVersion: string | null };
  chatModels: { name: string; maxContext: number | null }[];
  embeddingDimensions: number;
  metrics: RuntimeMetrics | null;
};
