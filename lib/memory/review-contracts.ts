import { z } from 'zod';

export const reviewAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('configure'), enabled: z.boolean() }),
  z.object({ action: z.literal('process') }),
  z.object({ action: z.literal('approve'), id: z.uuid() }),
  z.object({ action: z.literal('dismiss'), id: z.uuid() }),
]);

export type ReviewPage = {
  enabled: boolean;
  queuedCount: number;
  runningCount: number;
  failedCount: number;
  nextOffset: number | null;
  suggestions: {
    id: string;
    content: string;
    category: string;
    importanceScore: number;
    conversationId: string;
    conversationTitle: string;
  }[];
};
