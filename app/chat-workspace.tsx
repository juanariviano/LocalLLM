'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { maxConversationTitleLength, maxPromptLength, type ChatEvent, type ChatMessage, type ChatTurnInput, type Conversation, type HistoryPage } from '../lib/chat/contracts';
import { readNdjson } from '../lib/chat/ndjson';
import { errorMessage, mutateJson, requestJson } from '../lib/http-client';
import { ChatIcon } from './chat-icon';
import { ChatMarkdown } from './chat-markdown';
import { HistorySearch } from './history/history-search';
import { MemoryInspector } from './memory-inspector';
import { WorkspaceViewport, workspaceLink, workspaceNewAction } from './workspace-shell';

type ConversationPage = { conversations: Conversation[]; nextOffset: number | null; model: string | null; contextEnabled: boolean };

function writeConversationUrl(id?: string) {
  window.history.replaceState(null, '', id ? `/?chat=${id}` : '/');
}

const button = 'workspace-press rounded-[10px] px-3 py-2 text-sm font-medium transition-colors disabled:cursor-default disabled:opacity-50';
const subtle = `${button} hover:bg-console-panel`;
const replyAction = 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-console-muted transition-colors hover:bg-console-panel hover:text-console-text disabled:opacity-50';
const contextButton = 'chat-context-trigger workspace-press flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2.5 text-sm text-console-muted hover:bg-console-panel hover:text-console-accent';
const sidePanelQuery = '(min-width: 80rem)';

export function ChatWorkspace() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [historySearchOpen, setHistorySearchOpen] = useState(false);
  const [inspection, setInspection] = useState<{ replyId: string; citationId?: string } | null>(null);
  const [useMemory, setUseMemory] = useState(true);
  const [contextEnabled, setContextEnabled] = useState(true);
  const [defaultModel, setDefaultModel] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState('');
  const [chatModels, setChatModels] = useState<{ name: string }[]>([]);
  const [savedMemories, setSavedMemories] = useState<Record<string, 'saving' | 'saved' | 'pending'>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const contextDialog = useRef<HTMLDialogElement>(null);
  const historyDialog = useRef<HTMLDialogElement>(null);
  const contextToggle = useRef<HTMLButtonElement>(null);
  const transcript = useRef<HTMLDivElement | null>(null);
  const follow = useRef(true);
  const previousHeight = useRef<number | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    const id = new URLSearchParams(window.location.search).get('chat');
    const list = requestJson<ConversationPage>('/api/conversations', { signal: abort.signal }).then((page) => {
      setConversations(page.conversations);
      setNextOffset(page.nextOffset);
      setContextEnabled(page.contextEnabled);
      setDefaultModel(page.model);
    });
    void requestJson<{ models: { name: string }[] }>('/api/models', { signal: abort.signal })
      .then(({ models }) => setChatModels(models)).catch(() => {});
    const saved = id && requestJson<HistoryPage>(`/api/conversations/${encodeURIComponent(id)}`, { signal: abort.signal }).then((page) => {
      setConversation(page.conversation);
      setMessages(page.messages);
      setBefore(page.before);
    });
    void Promise.allSettled([list, saved]).then((results) => {
      if (abort.signal.aborted) return;
      const failure = results.find((result) => result.status === 'rejected');
      if (failure?.status === 'rejected') setError(errorMessage(failure.reason));
      setLoading(false);
    });
    return () => {
      abort.abort();
      activeRequest.current?.abort();
    };
  }, []);

  useLayoutEffect(() => {
    const element = transcript.current;
    if (!element) return;
    if (previousHeight.current !== null) {
      element.scrollTop += element.scrollHeight - previousHeight.current;
      previousHeight.current = null;
    } else if (follow.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages, contextOpen]);

  function newConversation() {
    follow.current = true;
    setConversation(null);
    setMessages([]);
    setBefore(null);
    setDraft('');
    setError('');
    setCopied(null);
    setInspection(null);
    writeConversationUrl();
  }

  async function loadHistory(id: string, cursor?: string) {
    setLoading(true);
    setError('');
    try {
      const suffix = cursor ? `?before=${encodeURIComponent(cursor)}` : '';
      const page = await requestJson<HistoryPage>(`/api/conversations/${id}${suffix}`);
      if (cursor) {
        previousHeight.current = transcript.current?.scrollHeight ?? null;
        setMessages((current) => [...page.messages, ...current]);
      } else {
        follow.current = true;
        setMessages(page.messages);
        setDraft('');
        setCopied(null);
        setInspection(null);
        writeConversationUrl(id);
      }
      setConversation(page.conversation);
      setBefore(page.before);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function moreConversations() {
    if (nextOffset === null) return;
    setLoading(true);
    setError('');
    try {
      const page = await requestJson<ConversationPage>(`/api/conversations?offset=${nextOffset}`);
      setConversations((current) => [...current, ...page.conversations.filter((item) => !current.some(({ id }) => id === item.id))]);
      setNextOffset(page.nextOffset);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function saveAsMemory(id: string) {
    setError('');
    setSavedMemories((current) => ({ ...current, [id]: 'saving' }));
    try {
      const saved = await mutateJson<{ hasEmbedding: boolean }>('/api/memories', 'POST', { sourceMessageId: id });
      setSavedMemories((current) => ({ ...current, [id]: saved.hasEmbedding ? 'saved' : 'pending' }));
    } catch (error) {
      setSavedMemories((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setError(errorMessage(error));
    }
  }

  async function renameCurrent() {
    if (!conversation) return;
    const title = window.prompt('Judul percakapan', conversation.title)?.trim();
    if (!title || title === conversation.title) return;
    if (title.length > maxConversationTitleLength) {
      setError(`Judul maksimal ${maxConversationTitleLength} karakter.`);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const updated = await mutateJson<Conversation>(`/api/conversations/${conversation.id}`, 'PATCH', { title });
      setConversation(updated);
      setConversations((current) => [updated, ...current.filter(({ id }) => id !== updated.id)]);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function removeCurrent() {
    if (!conversation || !window.confirm(`Hapus percakapan “${conversation.title}” dan semua pesannya? Memory yang disimpan tetap tersedia.`)) return;
    setLoading(true);
    setError('');
    try {
      await mutateJson(`/api/conversations/${conversation.id}`, 'DELETE', {});
      setConversations((current) => current.filter(({ id }) => id !== conversation.id));
      setNextOffset((current) => current === null ? null : Math.max(0, current - 1));
      newConversation();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function copyReply(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(message.id);
    } catch {
      setError('Jawaban tidak bisa disalin. Periksa izin clipboard browser.');
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (content) void sendTurn({ content, conversationId: conversation?.id });
  }

  const showReplyContext = useCallback((replyId: string, citationId?: string) => {
    setInspection({ replyId, citationId });
    if (window.matchMedia(sidePanelQuery).matches) setContextOpen(true);
    else contextDialog.current?.showModal();
  }, []);

  function showContextDialog() {
    contextDialog.current?.showModal();
  }

  async function sendTurn(input: ChatTurnInput) {
    if (activeRequest.current || loading) return;

    const abort = new AbortController();
    activeRequest.current = abort;
    follow.current = true;
    setStreaming(true);
    setError('');
    let replyId: string | undefined;
    let finished = false;

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, model: selectedModel || undefined, useMemory: useMemory && contextEnabled }),
        signal: abort.signal,
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? 'Gagal mengirim pesan.');
      }

      for await (const item of readNdjson(response.body)) {
        const update = item as ChatEvent;
        if (update.type === 'started') {
          replyId = update.reply.id;
          setInspection(null);
          setConversation(update.conversation);
          setConversations((current) => [update.conversation, ...current.filter(({ id }) => id !== update.conversation.id)]);
          setMessages((current) => current.some(({ id }) => id === update.prompt.id)
            ? [...current, update.reply] : [...current, update.prompt, update.reply]);
          if ('content' in input) setDraft('');
          writeConversationUrl(update.conversation.id);
        } else if (update.type === 'delta') {
          setMessages((current) => current.map((message) => message.id === replyId
            ? { ...message, content: message.content + update.content } : message));
        } else if (update.type === 'finished') {
          finished = true;
          const titled = update.conversation;
          if (titled) {
            setConversation((current) => current?.id === titled.id ? titled : current);
            setConversations((current) => current.map((chat) => chat.id === titled.id ? titled : chat));
          }
          const replaced = new Set(update.superseded);
          setMessages((current) => current.filter(({ id }) => !replaced.has(id))
            .map((message) => message.id === update.reply.id ? update.reply : message));
        } else if (update.type === 'error') {
          throw new Error(update.error);
        }
      }
      if (!finished) throw new Error('Koneksi terputus sebelum respons selesai.');
    } catch (error) {
      const status = abort.signal.aborted ? 'stopped' : 'failed';
      if (!finished && replyId) {
        setMessages((current) => current.map((message) => message.id === replyId ? { ...message, status } : message));
      }
      if (!abort.signal.aborted) setError(errorMessage(error));
    } finally {
      activeRequest.current = null;
      setStreaming(false);
    }
  }

  const busy = loading || streaming;
  const isEmpty = messages.length === 0;
  const latestPrompt = messages.findLast(({ role }) => role === 'user');
  const latestReply = messages.findLast(({ role, replyToMessageId }) => role === 'assistant' && replyToMessageId === latestPrompt?.id);
  const inspectedReply = messages.find(({ id, retrieval }) => id === inspection?.replyId && retrieval)
    ?? messages.findLast(({ role, retrieval }) => role === 'assistant' && retrieval);
  const inspectedPrompt = messages.find(({ id }) => id === inspectedReply?.replyToMessageId)?.content;
  const inspector = (
    <>
      <MemoryInspector report={inspectedReply?.retrieval} prompt={inspectedPrompt} contextEnabled={contextEnabled && useMemory}
        selection={inspection && inspection.replyId === inspectedReply?.id ? inspection : undefined} />
      {conversation && inspectedReply?.retrieval && (
        <Link href={`/network?chat=${conversation.id}&answer=${inspectedReply.id}`}
          className="mx-4 mb-4 inline-flex items-center gap-2 rounded-lg bg-console-accent-soft px-3 py-2 text-sm font-medium text-console-accent">
          <ChatIcon name="network" /> Buka peta Network
        </Link>
      )}
    </>
  );

  return (
    <WorkspaceViewport title="Percakapan" action={(dismiss) => (
      <button type="button" className={workspaceNewAction} aria-label="Percakapan baru" disabled={busy}
        onClick={() => { newConversation(); dismiss?.(); }}><ChatIcon name="plus" /> Baru</button>
    )} sidebar={(dismiss) => (
      <>
        <button type="button" aria-haspopup="dialog" aria-controls="conversation-search-dialog" disabled={busy}
          className={`${workspaceLink} shrink-0 border border-console-line bg-console-base text-left disabled:opacity-60`}
          onClick={() => {
            dismiss?.();
            const dialog = historyDialog.current;
            if (!dialog) return;
            dialog.showModal();
            dialog.querySelector('input')?.focus();
            setHistorySearchOpen(true);
          }}>
          <ChatIcon name="search" /><span className="flex-1">Cari percakapan</span><ChatIcon name="right" className="size-3.5" />
        </button>
        <nav aria-label="Riwayat percakapan" className="grid gap-1">
          <div className="flex justify-between px-2.5 pt-2 pb-1 text-xs font-medium text-console-muted">
            <span>Riwayat</span><span>{conversations.length}{nextOffset !== null ? '+' : ''}</span>
          </div>
          {conversations.map((item) => (
            <button key={item.id} type="button" aria-current={conversation?.id === item.id ? 'page' : undefined}
              className={`${workspaceLink} w-full text-left enabled:cursor-pointer disabled:opacity-60`} disabled={busy} title={item.title}
              onClick={() => { dismiss?.(); void loadHistory(item.id); }}>
              <ChatIcon name="message" className={`size-4 ${conversation?.id === item.id ? 'text-console-accent' : ''}`} />
              <span className="min-w-0 leading-[1.25] wrap-anywhere">{item.title}</span>
            </button>
          ))}
          {nextOffset !== null && <button type="button" className={subtle} disabled={busy} onClick={() => void moreConversations()}>Muat percakapan lain</button>}
        </nav>
      </>
    )}>
      <div className="grid h-full min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] overflow-hidden xl:grid-cols-[minmax(0,1fr)_auto]">
        <main className="relative isolate grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-console-base">
          <header className="relative z-10 flex min-h-[60px] min-w-0 items-center gap-2.5 bg-console-base px-4 py-2 sm:gap-3 sm:px-8">
            <span className="hidden text-sm text-console-muted sm:inline">Chat</span>
            <ChatIcon name="right" className="hidden size-3.5 text-console-tertiary sm:block" />
            <h1 className="min-w-0 flex-1 text-sm font-semibold wrap-anywhere sm:text-base" title={conversation?.title}>
              {conversation?.title ?? 'Percakapan baru'}
            </h1>
            <button type="button" aria-haspopup="dialog" aria-controls="context-dialog" className={`${contextButton} xl:hidden`}
              onClick={showContextDialog}><ChatIcon name="context" /> Konteks</button>
            <button ref={contextToggle} type="button" aria-expanded={contextOpen} aria-controls="desktop-context"
              className={`${contextButton} hidden aria-expanded:bg-console-accent-soft aria-expanded:text-console-accent xl:flex`}
              onClick={() => setContextOpen((open) => !open)}><ChatIcon name="context" /> Konteks</button>
            {conversation && (
              <details className="relative shrink-0">
                <summary aria-label="Opsi percakapan" title="Opsi percakapan"
                  className="grid size-8 cursor-pointer list-none place-items-center rounded-lg border border-console-line text-console-muted hover:bg-console-panel">
                  <ChatIcon name="more" />
                </summary>
                <div className="absolute right-0 z-10 mt-2 grid w-48 gap-1 rounded-[8px] border border-console-frame bg-console-surface p-1.5 shadow-lg">
                  <button type="button" className={`${subtle} text-left`} disabled={busy} onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open');
                    void renameCurrent();
                  }}>Ubah judul</button>
                  <button type="button" className={`${subtle} text-left text-console-error`} disabled={busy} onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open');
                    void removeCurrent();
                  }}>Hapus percakapan</button>
                </div>
              </details>
            )}
          </header>

          <div className={isEmpty ? 'chat-scroll relative min-h-0 overflow-y-auto px-4 sm:px-8' : 'relative min-h-0'}>
            <div className={isEmpty ? 'mx-auto flex min-h-full max-w-[45rem] flex-col justify-center gap-5 pt-8 pb-14 sm:gap-7 sm:pb-24' : 'grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto]'}>
              <div ref={transcript} className={isEmpty ? '' : 'chat-scroll overflow-y-auto px-4 sm:px-8'} onScroll={() => {
                const element = transcript.current;
                if (element) follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
              }}>
                <div className={isEmpty ? '' : 'mx-auto flex min-h-full max-w-[48rem] flex-col gap-7 py-5 sm:py-7'}>
                  {before && conversation && <button type="button" className={`${subtle} self-center`} disabled={busy} onClick={() => void loadHistory(conversation.id, before)}>Muat pesan sebelumnya</button>}
                  {isEmpty && (
                    <section>
                      <h2 className="text-[clamp(2rem,4.2vw,3rem)] leading-tight font-semibold tracking-[-.055em]">Mulai chat</h2>
                      <p className="mt-2 max-w-md text-sm leading-6 text-console-muted sm:text-base">
                        Kirim pesan ke model lokal. Aktifkan Konteks untuk menyertakan sumber tersimpan.
                      </p>
                    </section>
                  )}
                  {messages.map((message) => {
                    const isUser = message.role === 'user';

                    return (
                      <article key={message.id} className={isUser ? 'flex max-w-[94%] items-start gap-2 self-end sm:max-w-[80%] sm:gap-3' : 'w-full'}>
                        <div className={isUser ? 'min-w-0 rounded-2xl rounded-tr-[5px] bg-console-panel px-4 py-3 sm:px-5 sm:py-4' : 'min-w-0'}>
                          <h2 className={isUser ? 'sr-only' : 'mb-2.5 flex min-w-0 flex-wrap items-center gap-x-2.5 text-[13px] font-semibold text-console-text'}>
                            {!isUser && <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-console-accent-soft font-mono text-xs text-console-accent">&gt;_</span>}
                            {isUser ? 'Kamu' : 'Personal AI'}
                            {message.model && <span className="wrap-anywhere text-xs font-normal text-console-muted">{message.model}</span>}
                          </h2>
                          {message.content && (message.role === 'assistant' && message.status !== 'streaming' ? (
                            <ChatMarkdown content={message.content} messageId={message.id} onCitation={showReplyContext}
                              sources={message.retrieval?.items} />
                          ) : (
                            <p className="whitespace-pre-wrap wrap-anywhere text-[15px] leading-6">{message.content}</p>
                          ))}
                          {isUser && message.status === 'completed' && (
                            <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-console-muted hover:text-console-accent disabled:cursor-default"
                              onClick={() => void saveAsMemory(message.id)} disabled={busy || Boolean(savedMemories[message.id])}>
                              <ChatIcon name={savedMemories[message.id] ? 'check' : 'memory'} className="size-3.5" />
                              {{ saving: 'Menyimpan…', saved: 'Memory tersimpan', pending: 'Memory tersimpan · embedding tertunda' }[savedMemories[message.id]] ?? 'Simpan sebagai memory'}
                            </button>
                          )}
                          {message.status === 'streaming' && !message.content && <p className="text-sm text-console-muted" role="status">Menyiapkan respons…</p>}
                          {message.status === 'failed' && <p className="mt-1 text-sm text-console-error">Respons terputus. Cek status layanan atau kirim ulang pesan.</p>}
                          {message.status === 'stopped' && <p className="mt-1 text-sm text-console-muted">Respons dihentikan.</p>}
                          {message.role === 'assistant' && message.status !== 'streaming' && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {message.content && (
                                <button type="button" className={replyAction} onClick={() => void copyReply(message)}>
                                  <ChatIcon name={copied === message.id ? 'check' : 'copy'} className="size-3.5" />
                                  {copied === message.id ? 'Tersalin' : 'Salin jawaban'}
                                </button>
                              )}
                              {conversation && message.id === latestReply?.id && (
                                <button type="button" className={replyAction} disabled={busy}
                                  onClick={() => void sendTurn({ conversationId: conversation.id, regenerateReplyId: message.id })}>
                                  <ChatIcon name="retry" className="size-3.5" /> Buat ulang
                                </button>
                              )}
                              {message.retrieval && (
                                <button type="button" className={replyAction} onClick={() => showReplyContext(message.id)}>
                                  <ChatIcon name="context" className="size-3.5" /> Lihat konteks
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        {isUser && <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-console-panel text-console-muted sm:size-10"><ChatIcon name="user" /></span>}
                      </article>
                    );
                  })}
                </div>
              </div>

              <div className={isEmpty ? '' : 'bg-console-base px-4 pt-2 pb-3 sm:px-8 sm:pb-5'}>
                <form onSubmit={sendMessage} className={`mx-auto ${isEmpty ? 'max-w-[45rem]' : 'max-w-[48rem]'}`}>
                  {error && <p role="alert" className="mb-3 text-sm text-console-error">{error}</p>}
                  <div className="overflow-hidden rounded-2xl border border-console-line bg-console-surface transition-colors focus-within:border-console-frame">
                    <div className="flex items-start bg-console-panel px-3.5 pt-3 pb-2 sm:px-5 sm:pt-4">
                      <textarea aria-label="Pesan" placeholder="Tulis pesan ke model lokal..." rows={isEmpty ? 4 : 2} maxLength={maxPromptLength} value={draft}
                        className="min-w-0 flex-1 resize-none text-base leading-6 placeholder:text-console-muted focus-visible:outline-none"
                        onChange={(event) => setDraft(event.target.value)} readOnly={streaming}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            event.currentTarget.form?.requestSubmit();
                          }
                        }} />
                    </div>
                    <div className="flex min-w-0 items-center gap-2 p-2.5 sm:gap-2.5">
                      <div className="relative min-w-0 max-w-64 flex-1">
                        <select aria-label="Model chat" value={selectedModel} disabled={loading || streaming || chatModels.length === 0}
                          className="block w-full appearance-none h-10 truncate rounded-[10px] border border-console-line bg-console-base pr-7 pl-2.5 text-xs sm:text-sm text-console-text disabled:opacity-60 sm:pl-3"
                          onChange={(event) => setSelectedModel(event.target.value)}>
                          <option value="">{defaultModel ? `Default · ${defaultModel}` : 'Model default'}</option>
                          {chatModels.map(({ name }) => <option key={name} value={name}>{name}</option>)}
                        </select>
                        <ChatIcon name="down" className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-console-muted" />
                      </div>
                      <label className="chat-context-switch inline-flex shrink-0 cursor-pointer items-center h-10 gap-1.5 rounded-[10px] border border-console-line px-2 text-xs sm:text-sm text-console-muted transition-colors has-checked:bg-console-accent-soft has-checked:text-console-accent has-disabled:cursor-not-allowed has-disabled:opacity-50 sm:gap-1.5 sm:px-2.5">
                        <input type="checkbox" aria-label="Gunakan konteks" className="sr-only" checked={useMemory && contextEnabled} disabled={streaming || !contextEnabled}
                          onChange={(event) => setUseMemory(event.target.checked)} />
                        <ChatIcon name="context" className="size-3.5" /> Konteks
                      </label>
                      {streaming ? (
                        <button type="button" title="Hentikan" aria-label="Hentikan"
                          className="workspace-press ml-auto grid size-10 shrink-0 place-items-center rounded-[10px] border border-console-frame text-console-accent hover:bg-console-panel"
                          onClick={() => activeRequest.current?.abort()}><ChatIcon name="stop" className="size-[18px]" /></button>
                      ) : (
                        <button type="submit" title="Kirim" aria-label="Kirim"
                          className="workspace-press ml-auto grid size-10 shrink-0 place-items-center rounded-[10px] bg-console-action text-console-on-action transition-colors hover:bg-console-action-hover disabled:cursor-default disabled:bg-console-panel disabled:text-console-muted"
                          disabled={loading || !draft.trim()}>
                          <ChatIcon name="send" className="size-[18px]" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 hidden text-right text-xs text-console-muted sm:block">
                    <kbd className="rounded border border-console-line bg-console-panel px-1.5 py-0.5">Shift</kbd>
                    {' + '}<kbd className="rounded border border-console-line bg-console-panel px-1.5 py-0.5">Enter</kbd> untuk baris baru
                  </p>
                </form>
                {isEmpty && (
                  <section aria-label="Sumber konteks" className="mt-5">
                    <p className="mb-2 text-xs font-medium text-console-muted">Sumber konteks</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {([
                        { href: '/memory', label: 'Memory', description: 'Fakta dan preferensi', icon: 'memory' },
                        { href: '/knowledge', label: 'Knowledge', description: 'Dokumen rujukan', icon: 'knowledge' },
                      ] as const).map(({ href, label, description, icon }) => (
                        <Link key={href} href={href} className="flex min-w-0 items-center gap-2.5 rounded-lg border border-console-line px-3 py-2 hover:bg-console-panel">
                          <ChatIcon name={icon} className="size-4 text-console-accent" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold">{label}</span>
                            <span className="block text-xs text-console-muted">{description}</span>
                          </span>
                          <ChatIcon name="right" className="size-3.5 text-console-tertiary" />
                        </Link>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>
        </main>

        <aside id="desktop-context" aria-labelledby="desktop-context-title" data-open={contextOpen} inert={!contextOpen}
          className="workspace-resizing-panel relative hidden min-h-0 overflow-hidden bg-console-surface [--workspace-panel-width:19rem] xl:block">
          <div className="absolute inset-y-0 right-0 flex w-(--workspace-panel-width) flex-col border-l border-console-line">
            <div className="flex h-[60px] shrink-0 items-center justify-between gap-2 px-4">
              <h2 id="desktop-context-title" className="text-sm font-semibold">Konteks jawaban</h2>
              <button type="button" aria-label="Tutup konteks" className="grid size-8 place-items-center rounded-lg hover:bg-console-panel"
                onClick={() => { setContextOpen(false); contextToggle.current?.focus(); }}><ChatIcon name="close" /></button>
            </div>
            <div key={inspectedReply?.id} className="chat-scroll min-h-0 flex-1 overflow-y-auto">{inspector}</div>
          </div>
        </aside>

        <dialog id="conversation-search-dialog" ref={historyDialog} aria-labelledby="conversation-search-title"
          className="workspace-dialog chat-context-dialog fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-[36rem] overflow-y-auto overscroll-contain rounded-2xl border border-console-line bg-console-surface p-0 text-console-text shadow-xl backdrop:bg-black/55"
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.close();
          }}
          onClose={(event) => setHistorySearchOpen(event.currentTarget.open)}>
          <div className="grid gap-4 p-4 sm:p-5">
            <header className="flex items-center justify-between gap-3">
              <h2 id="conversation-search-title" className="text-lg font-semibold tracking-tight">Cari percakapan</h2>
              <button type="button" aria-label="Tutup pencarian" className="grid size-8 shrink-0 place-items-center rounded-lg text-console-muted hover:bg-console-panel"
                onClick={() => historyDialog.current?.close()}><ChatIcon name="close" /></button>
            </header>
            <HistorySearch active={historySearchOpen}
              resultsClassName="chat-scroll max-h-[min(58dvh,30rem)] overflow-y-auto overscroll-contain"
              onSelect={(id) => {
                historyDialog.current?.close();
                if (id !== conversation?.id && !busy) void loadHistory(id);
              }} />
          </div>
        </dialog>

        <dialog id="context-dialog" ref={contextDialog} aria-labelledby="context-dialog-title"
          className="workspace-dialog chat-context-dialog fixed inset-x-0 top-auto bottom-0 m-0 max-h-[82dvh] w-full max-w-none overflow-hidden border border-console-frame bg-console-surface p-0 text-console-text shadow-xl backdrop:bg-black/55 sm:inset-0 sm:m-auto sm:w-[calc(100%_-_2rem)] sm:max-w-[29rem] sm:rounded-[6px]">
          <div className="flex h-12 items-center justify-between border-b border-console-line px-4">
            <h2 id="context-dialog-title" className="text-sm font-medium">Konteks jawaban</h2>
            <button type="button" className="rounded-[4px] border border-console-line px-2.5 py-1.5 text-xs hover:bg-console-panel"
              onClick={() => contextDialog.current?.close()}>Tutup</button>
          </div>
          <div key={inspectedReply?.id} className="max-h-[calc(82dvh_-_3rem)] overflow-y-auto">{inspector}</div>
        </dialog>
      </div>
    </WorkspaceViewport>
  );
}
