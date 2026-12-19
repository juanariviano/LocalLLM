import 'server-only';
import { formatRetrievedContext, type RetrievalReport } from './contracts';

export const systemMessage = 'You are a personal assistant. Respond in the language used by the user unless they ask for another language. Protect private information and say when you are unsure.';

function normalized(content: string) {
  return content.trim().toLowerCase().replace(/\s+/g, ' ');
}

function excerpt(content: string, bytes: number) {
  if (Buffer.byteLength(content) <= bytes) return content;
  return new TextDecoder().decode(Buffer.from(content).subarray(0, bytes - 3)).replace(/\uFFFD$/, '') + '…';
}

export function buildChatContext(prompt: string, recent: { role: string; content: string }[], budget: number, retrieval: RetrievalReport) {
  const memoryBudget = Math.min(1400, Math.floor(budget * 0.65));
  const items: RetrievalReport['items'] = [];
  const known = new Set([normalized(prompt)]);

  for (const item of retrieval.items) {
    if (memoryBudget < 180) break;
    if (!item.content) continue;
    const key = normalized(item.content);
    if (!known.has(key)) {
      const excerptLimit = item.kind === 'knowledge' ? 700 : 500;
      const candidate = {
        ...item,
        citationId: `S${items.length + 1}`,
        content: excerpt(item.content, Math.min(excerptLimit, Math.floor(memoryBudget / 2))),
      };
      if (Buffer.byteLength(formatRetrievedContext([...items, candidate])) <= memoryBudget) {
        items.push(candidate);
        known.add(key);
      }
    }
  }

  const memoryContext = formatRetrievedContext(items);
  let remaining = budget - Buffer.byteLength(memoryContext);
  const history: typeof recent = [];

  for (const message of recent) {
    if (known.has(normalized(message.content))) continue;
    remaining -= Buffer.byteLength(message.content) + 32;
    if (remaining < 0) break;
    history.push(message);
  }

  return {
    context: [{ role: 'system', content: systemMessage + memoryContext }, ...history.reverse(), { role: 'user', content: prompt }],
    report: { ...retrieval, status: retrieval.status === 'used' && items.length === 0 ? 'budget' as const : retrieval.status, items },
  };
}
