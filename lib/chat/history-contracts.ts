export type HistorySearchPage = {
  results: {
    id: string;
    conversationId: string;
    title: string;
    role: 'user' | 'assistant';
    snippet: string;
    createdAt: string;
  }[];
  nextOffset: number | null;
};
