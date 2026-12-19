'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ChatMessage, Conversation, HistoryPage } from '../../lib/chat/contracts';
import { errorMessage, requestJson } from '../../lib/http-client';
import { retrievalMethodLabel, retrievalScoreLabel, type RetrievalReport } from '../../lib/retrieval/contracts';
import { ChatIcon } from '../chat-icon';
import { WorkspaceEmpty, WorkspacePage, workspaceField, workspacePanel, workspaceSubtle } from '../workspace-ui';

type ConversationList = { conversations: Conversation[]; nextOffset: number | null };
type Source = RetrievalReport['items'][number];

const sourceKind = {
  knowledge: { label: 'Knowledge', icon: 'knowledge' },
  memory: { label: 'Memory', icon: 'memory' },
  history: { label: 'Riwayat', icon: 'message' },
} as const;

const reportStatus: Record<RetrievalReport['status'], string> = {
  used: 'Konteks yang dikirim berisi sumber berikut.',
  empty: 'Pencarian konteks belum menemukan sumber yang relevan.',
  disabled: 'Pencarian konteks dinonaktifkan untuk jawaban ini.',
  unavailable: 'Pencarian konteks tidak tersedia saat jawaban dibuat.',
  budget: 'Sumber dilewati karena sudah ada di pesan atau ruang konteks terbatas.',
};

const answerDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const scoreFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 });

function writeSelection(chat: string, answer?: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('chat', chat);
  if (answer) url.searchParams.set('answer', answer);
  else url.searchParams.delete('answer');
  window.history.replaceState(null, '', url);
}

function sourceLabel(source: Source) {
  if (source.content === null) return 'Sumber dihapus';
  if (source.kind === 'memory') return source.content.split('\n', 1)[0] || 'Memory tersimpan';
  return source.title || sourceKind[source.kind].label;
}

function SourceCard({ source, method }: { source: Source; method: RetrievalReport['method'] }) {
  const href = source.content === null ? null : source.kind === 'knowledge' ? `/knowledge?document=${source.documentId}`
    : source.kind === 'history' ? `/?chat=${source.conversationId}` : '/memory';

  return (
    <div className="workspace-enter mt-4 border-t border-console-line pt-4">
      <div className="flex items-center gap-2 text-xs font-medium text-console-muted">
        <ChatIcon name={sourceKind[source.kind].icon} className="size-4 text-console-accent" />
        {sourceKind[source.kind].label}
      </div>
      <h3 className="mt-1 line-clamp-2 text-base font-semibold wrap-anywhere" title={sourceLabel(source)}>{sourceLabel(source)}</h3>
      <dl className="mt-3 grid gap-2 rounded-lg bg-console-panel p-3 text-xs">
        <div className="flex justify-between gap-3"><dt className="text-console-muted">Kategori</dt><dd className="min-w-0 text-right wrap-anywhere">{source.category}</dd></div>
        <div className="flex justify-between gap-3">
          <dt className="text-console-muted">{retrievalScoreLabel[method]}</dt>
          <dd className="tabular-nums">{scoreFormat.format(source.score)}</dd>
        </div>
      </dl>
      <p className="chat-scroll mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-sm leading-6">{source.content ?? 'Cuplikan dihapus.'}</p>
      {href && (
        <Link href={href} className="mt-4 inline-flex items-center gap-1.5 rounded text-sm font-medium text-console-accent hover:underline">
          {source.kind === 'memory' ? 'Buka Memory' : 'Buka sumber'} <ChatIcon name="right" className="size-3.5" />
        </Link>
      )}
    </div>
  );
}

function NetworkGraph({ title, sources, selected, onSelect }: {
  title: string;
  sources: Source[];
  selected: Source | undefined;
  onSelect: (source: Source) => void;
}) {
  return (
    <div className="@container">
      <div className="grid items-center gap-3 @md:grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1fr)] @md:gap-0 @xl:grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center gap-2 rounded-lg border border-console-line bg-console-panel p-3">
          <ChatIcon name="message" className="size-[18px] text-console-accent" />
          <div className="min-w-0">
            <p className="text-xs text-console-muted">Percakapan</p>
            <p className="line-clamp-2 text-sm font-semibold wrap-anywhere">{title}</p>
          </div>
        </div>
        <svg aria-hidden="true" className="hidden h-full w-full self-stretch text-console-frame @md:block"
          viewBox="0 0 100 100" preserveAspectRatio="none">
          {sources.map((source, index) => {
            const y = (index + 0.5) * 100 / sources.length;
            return <path key={`${source.kind}:${source.id}`} d={`M0 50 C45 50 55 ${y} 100 ${y}`} fill="none"
              stroke="currentColor" strokeWidth={source === selected ? 1.5 : 1} vectorEffect="non-scaling-stroke"
              className={source === selected ? 'text-console-accent' : undefined} />;
          })}
        </svg>
        <ul className="grid auto-rows-fr border-l border-console-line pl-3 @md:border-0 @md:pl-0">
          {sources.map((source) => (
            <li key={`${source.kind}:${source.id}`} className="flex min-w-0 py-1">
              <button type="button" aria-pressed={source === selected} title={sourceLabel(source)}
                className="workspace-press flex min-h-[66px] w-full min-w-0 items-center gap-2 rounded-lg border border-console-line px-3 py-2 text-left hover:bg-console-panel aria-pressed:border-console-accent aria-pressed:bg-console-accent-soft"
                onClick={() => onSelect(source)}>
                <ChatIcon name={sourceKind[source.kind].icon} className="size-[18px] text-console-accent" />
                <span className="min-w-0">
                  <span className="block text-xs text-console-muted">{sourceKind[source.kind].label}</span>
                  <span className="line-clamp-2 text-sm font-semibold wrap-anywhere">{sourceLabel(source)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function NetworkWorkspace({ initialChat, initialAnswer, kind }: {
  initialChat?: string;
  initialAnswer?: string;
  kind?: 'memory' | 'knowledge';
}) {
  const [list, setList] = useState<ConversationList | null>(null);
  const [chatId, setChatId] = useState(initialChat ?? '');
  const [history, setHistory] = useState<HistoryPage | null>(null);
  const [answerId, setAnswerId] = useState(initialAnswer ?? '');
  const [selectedKey, setSelectedKey] = useState('');
  const [listBusy, setListBusy] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [listError, setListError] = useState('');
  const [historyError, setHistoryError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    void requestJson<ConversationList>('/api/conversations', { signal: abort.signal }).then((page) => {
      if (abort.signal.aborted) return;
      setList(page);
      if (!initialChat) setChatId(page.conversations[0]?.id ?? '');
    }).catch((error) => { if (!abort.signal.aborted) setListError(errorMessage(error)); });
    return () => abort.abort();
  }, [initialChat]);

  useEffect(() => {
    if (!chatId) return;
    const abort = new AbortController();
    const endpoint = `/api/conversations/${encodeURIComponent(chatId)}`;
    const target = chatId === initialChat ? initialAnswer : undefined;

    async function readHistory() {
      let page = await requestJson<HistoryPage>(endpoint, { signal: abort.signal });
      while (target && page.before && !page.messages.some(({ id }) => id === target)) {
        const older = await requestJson<HistoryPage>(`${endpoint}?before=${encodeURIComponent(page.before)}`, { signal: abort.signal });
        page = { ...page, messages: [...older.messages, ...page.messages], before: older.before };
      }
      return page;
    }

    setHistoryBusy(true);
    setHistoryError('');
    void readHistory().then((page) => { if (!abort.signal.aborted) setHistory(page); })
      .catch((error) => { if (!abort.signal.aborted) setHistoryError(errorMessage(error)); })
      .finally(() => { if (!abort.signal.aborted) setHistoryBusy(false); });
    return () => abort.abort();
  }, [chatId, initialChat, initialAnswer]);

  async function loadMoreChats() {
    if (listBusy || list?.nextOffset == null) return;
    setListBusy(true);
    setListError('');
    try {
      const page = await requestJson<ConversationList>(`/api/conversations?offset=${list.nextOffset}`);
      setList((current) => ({
        ...page,
        conversations: [...(current?.conversations ?? []), ...page.conversations.filter((item) => !current?.conversations.some(({ id }) => id === item.id))],
      }));
    } catch (error) {
      setListError(errorMessage(error));
    } finally {
      setListBusy(false);
    }
  }

  async function loadEarlierAnswers() {
    if (historyBusy || !history?.before || history.conversation.id !== chatId) return;
    const cursor = history.before;
    setHistoryBusy(true);
    setHistoryError('');
    try {
      const page = await requestJson<HistoryPage>(`/api/conversations/${encodeURIComponent(chatId)}?before=${encodeURIComponent(cursor)}`);
      setHistory((current) => current?.conversation.id === chatId && current.before === cursor
        ? { ...current, messages: [...page.messages, ...current.messages], before: page.before } : current);
    } catch (error) {
      setHistoryError(errorMessage(error));
    } finally {
      setHistoryBusy(false);
    }
  }

  const current = history?.conversation.id === chatId ? history : null;
  const conversations = list?.conversations ?? [];
  const messages = current?.messages ?? [];
  const replies = messages.filter((message) => message.role === 'assistant' && (message.retrieval || message.status === 'completed')).toReversed();
  const answer = replies.find(({ id }) => id === answerId) ?? replies.find(({ retrieval }) => retrieval) ?? replies[0];
  const prompts = new Map<string, ChatMessage>(messages.filter(({ role }) => role === 'user').map((message) => [message.id, message]));
  const prompt = answer?.replyToMessageId ? prompts.get(answer.replyToMessageId) : undefined;
  const report = answer?.retrieval;
  const sources = (report?.items ?? []).filter((source) => !kind || source.kind === kind);
  const selected = sources.find((source) => selectedKey === `${source.kind}:${source.id}`);
  const emptyMessage = kind && report?.items.length ? `Jawaban ini tidak memakai sumber ${sourceKind[kind].label}.`
    : report ? reportStatus[report.status] : 'Belum ada sumber konteks yang tercatat untuk percakapan ini.';

  return (
    <WorkspacePage title="Network" description="Lihat sumber konteks yang dipakai untuk sebuah jawaban.">
      <div className="mb-4 flex flex-wrap items-end gap-x-3 gap-y-2">
        <label className="grid w-full max-w-88 gap-1.5 text-sm font-medium sm:w-68">Percakapan
          <select aria-label="Percakapan" value={chatId} className={workspaceField} disabled={historyBusy || (!conversations.length && !chatId)}
            onChange={(event) => {
              const id = event.target.value;
              setChatId(id);
              setAnswerId('');
              setSelectedKey('');
              writeSelection(id);
            }}>
            {!chatId && <option value="">{list || listError ? 'Belum ada percakapan' : 'Memuat percakapan…'}</option>}
            {chatId && !conversations.some(({ id }) => id === chatId) && <option value={chatId}>{current?.conversation.title ?? 'Percakapan terpilih'}</option>}
            {conversations.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        {replies.length > 1 && (
          <label className="grid w-full max-w-88 gap-1.5 text-sm font-medium sm:w-68">Jawaban
            <select aria-label="Jawaban" value={answer?.id ?? ''} className={workspaceField} onChange={(event) => {
              setAnswerId(event.target.value);
              setSelectedKey('');
              writeSelection(chatId, event.target.value);
            }}>
              {replies.map((reply) => {
                const question = reply.replyToMessageId ? prompts.get(reply.replyToMessageId)?.content : undefined;
                return <option key={reply.id} value={reply.id}>{answerDate.format(new Date(reply.createdAt))}{question ? ` · ${question.slice(0, 60)}` : ''}</option>;
              })}
            </select>
          </label>
        )}
        {list?.nextOffset != null && <button type="button" className={workspaceSubtle} disabled={listBusy} onClick={() => void loadMoreChats()}>Muat percakapan lain</button>}
        {current?.before && <button type="button" className={workspaceSubtle} disabled={historyBusy} onClick={() => void loadEarlierAnswers()}>Muat jawaban sebelumnya</button>}
      </div>
      {listError && <p role="alert" className="mb-3 text-sm text-console-error">{listError}</p>}
      {historyError && <p role="alert" className="mb-3 text-sm text-console-error">{historyError}</p>}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <section className={`${workspacePanel} min-w-0 p-4 sm:p-5`} aria-labelledby="network-map-heading">
          <h2 id="network-map-heading" className="mb-4 text-sm font-semibold">Peta sumber</h2>
          {(!list && !listError) || (chatId && !current && !historyError) ? (
            <p role="status" className="text-sm text-console-muted">Memuat peta sumber…</p>
          ) : sources.length && current ? (
            <NetworkGraph title={current.conversation.title} sources={sources} selected={selected}
              onSelect={(source) => setSelectedKey(`${source.kind}:${source.id}`)} />
          ) : (
            <WorkspaceEmpty icon="network">{emptyMessage}</WorkspaceEmpty>
          )}
        </section>
        {current && (
          <aside aria-labelledby="network-context-heading" className={`${workspacePanel} min-w-0 p-4 sm:p-5`}>
            <h2 id="network-context-heading" className="text-sm font-semibold">Konteks jawaban</h2>
            {prompt && (
              <>
                <p className="mt-4 text-xs font-medium text-console-accent">Pertanyaan</p>
                <p className="mt-1 line-clamp-3 text-sm font-medium wrap-anywhere" title={prompt.content}>{prompt.content}</p>
              </>
            )}
            {report && (
              <dl className="mt-4 grid gap-2 text-xs">
                <div className="flex justify-between gap-3"><dt className="text-console-muted">Sumber yang dipakai</dt><dd>{report.items.length} dari {report.candidateCount} kandidat</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-console-muted">Metode</dt><dd>{retrievalMethodLabel[report.method]}</dd></div>
              </dl>
            )}
            {selected && report ? <SourceCard key={`${selected.kind}:${selected.id}`} source={selected} method={report.method} /> : sources.length > 0 && <p className="mt-4 text-sm text-console-muted">Pilih sumber untuk membaca cuplikannya.</p>}
            <Link href={`/?chat=${current.conversation.id}`} className="mt-4 inline-flex items-center gap-1.5 rounded text-sm font-medium text-console-accent hover:underline">
              Buka percakapan <ChatIcon name="right" className="size-3.5" />
            </Link>
          </aside>
        )}
      </div>
    </WorkspacePage>
  );
}
