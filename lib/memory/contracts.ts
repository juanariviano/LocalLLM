import { z } from 'zod';

export const memoryCategories = {
  general: 'Umum', personal: 'Pribadi', preference: 'Preferensi', project: 'Proyek',
  goal: 'Tujuan', decision: 'Keputusan', workflow: 'Alur kerja',
};

export const maxMemoryLength = 4000;
export const memoryCategory = z.enum(Object.keys(memoryCategories) as (keyof typeof memoryCategories)[]);
export const memorySearchMode = z.enum(['keyword', 'semantic']);
export const maxMergeMemories = 5;
export const memoryFields = z.object({
  content: z.string().trim().min(1).max(maxMemoryLength),
  category: memoryCategory,
  importanceScore: z.number().gte(0).lte(1),
});
const revision = z.string().regex(/^\d+$/);
export const createMemoryInput = z.union([memoryFields.strict(), z.strictObject({ sourceMessageId: z.uuid() })]);
export const mutateMemoryInput = z.discriminatedUnion('action', [
  memoryFields.extend({ action: z.literal('edit'), revision }),
  z.object({ action: z.literal('archive'), isActive: z.boolean(), revision }),
  z.object({ action: z.literal('embed'), revision }),
]);
export const deleteMemoryInput = z.object({ revision });
export const mergeMemoryInput = memoryFields.extend({
  sources: z.array(z.object({ id: z.uuid(), revision })).min(2).max(maxMergeMemories),
}).refine(({ sources }) => new Set(sources.map(({ id }) => id)).size === sources.length);

export type MemoryFields = z.infer<typeof memoryFields>;
export type MemorySearchMode = z.infer<typeof memorySearchMode>;
export type Memory = Omit<MemoryFields, 'category'> & {
  id: string;
  category: string;
  isActive: boolean;
  hasEmbedding: boolean;
  sourceConversationId: string | null;
  sourceConversationTitle: string | null;
  updatedAt: string;
  revision: string;
  score: number | null;
};
