import { NetworkWorkspace } from './network-workspace';

export default async function NetworkPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { chat, answer, source } = await searchParams;
  const chatId = typeof chat === 'string' ? chat : undefined;
  const answerId = typeof answer === 'string' ? answer : undefined;
  return <NetworkWorkspace key={JSON.stringify([chatId, answerId])} initialChat={chatId} initialAnswer={answerId}
    kind={source === 'knowledge' || source === 'memory' ? source : undefined} />;
}
