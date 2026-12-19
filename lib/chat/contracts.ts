import type { messages } from '../db/schema';
import type { RetrievalReport } from '../retrieval/contracts';

export const maxPromptLength = 4000;
export const maxConversationTitleLength = 100;

export type ChatTurnInput = { content: string; conversationId?: string } | { conversationId: string; regenerateReplyId: string };

export type Conversation = { id: string; title: string; updatedAt: string };
export type ChatMessage = Pick<typeof messages.$inferSelect, 'id' | 'role' | 'content' | 'model' | 'status' | 'replyToMessageId'> & {
  createdAt: string;
  retrieval?: RetrievalReport;
};

export type ChatEvent =
  | { type: 'started'; conversation: Conversation; prompt: ChatMessage; reply: ChatMessage }
  | { type: 'delta'; content: string }
  | { type: 'finished'; reply: ChatMessage; superseded: string[]; conversation?: Conversation }
  | { type: 'error'; error: string };

export type HistoryPage = {
  conversation: Conversation;
  messages: ChatMessage[];
  before: string | null;
};
