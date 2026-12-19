import { z } from 'zod';

export const maxKnowledgeLength = 24000;
export const knowledgeFields = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(maxKnowledgeLength),
  category: z.string().trim().min(1).max(60),
  source: z.string().trim().max(500),
});
export const knowledgeRevision = z.object({ revision: z.string().regex(/^\d+$/) });
export const editKnowledgeInput = knowledgeFields.extend({ ...knowledgeRevision.shape, reembed: z.boolean().optional() });

export type KnowledgeFields = z.infer<typeof knowledgeFields>;
export type KnowledgeSummary = Omit<KnowledgeFields, 'content' | 'source'> & {
  id: string;
  preview: string;
  source: string | null;
  chunkCount: number;
  revision: string;
  score: number | null;
};
export type KnowledgeDocument = KnowledgeFields & { id: string; revision: string };
