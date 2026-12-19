'use client';

import Link from 'next/link';
import { Suspense, use, useEffect, useState } from 'react';
import type { HistorySearchPage } from '../../lib/chat/history-contracts';
import { errorMessage, requestJson } from '../../lib/http-client';
import { ChatIcon } from '../chat-icon';
import { WorkspaceEmpty, WorkspaceSearch, workspacePanel, workspaceSecondary } from '../workspace-ui';

const debounceMs = 350;
const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

type SearchOutcome = { page: HistorySearchPage } | { error: string };

type SearchRequest = {
  query: string;
  signal: AbortSignal;
  outcome: Promise<SearchOutcome>;
};

function fetchHistory(query: string, signal: AbortSignal, offset = 0) {
  const params = new URLSearchParams({ q: query, offset: String(offset) });
  return requestJson<HistorySearchPage>(`/api/history?${params}`, { signal });
}

function SearchLoading() {
  return (
    <div role="status" className={`${workspacePanel} space-y-3 p-4 text-sm text-console-muted`}>
      <p>Mencari percakapan…</p>
      <div aria-hidden="true" className="grid gap-2 motion-safe:animate-pulse">
        <div className="h-2.5 w-3/5 rounded-full bg-console-panel" />
        <div className="h-2.5 w-4/5 rounded-full bg-console-panel" />
      </div>
    </div>
  );
}

function HistoryResults({ initialPage, request, onSelect }: {
  initialPage: HistorySearchPage;
  request: SearchRequest;
  onSelect?: (id: string) => void;
}) {
  const [page, setPage] = useState(initialPage);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  async function loadMore() {
    if (loadingMore || page.nextOffset === null) return;
    setLoadingMore(true);
    setError('');
    try {
      const next = await fetchHistory(request.query, request.signal, page.nextOffset);
      if (request.signal.aborted) return;
      setPage((current) => {
        const seen = new Set(current.results.map(({ id }) => id));
        return { ...next, results: [...current.results, ...next.results.filter(({ id }) => !seen.has(id))] };
      });
    } catch (error) {
      if (!request.signal.aborted) setError(errorMessage(error));
    } finally {
      if (!request.signal.aborted) setLoadingMore(false);
    }
  }

  if (page.results.length === 0) {
    return <WorkspaceEmpty icon="search">Belum ada percakapan yang cocok.</WorkspaceEmpty>;
  }

  return (
    <section aria-label="Hasil pencarian" className={`workspace-enter ${workspacePanel} overflow-hidden`}>
      <header className="flex justify-between bg-console-panel px-4 py-2.5 text-xs font-medium text-console-muted">
        <span>Hasil pencarian</span>
        <span>{page.results.length}{page.nextOffset !== null ? '+' : ''}</span>
      </header>
      <ul className="divide-y divide-console-line">
        {page.results.map((hit) => {
          const item = (
            <>
              <span className="flex min-w-0 items-start gap-2 text-sm font-semibold wrap-anywhere">
                <ChatIcon name="message" className="mt-0.5 size-4 text-console-accent" />
                <span className="min-w-0">{hit.title}</span>
              </span>
              <span className={`mt-1 block whitespace-pre-wrap wrap-anywhere text-sm leading-5 ${onSelect ? 'line-clamp-2' : ''}`}>{hit.snippet}</span>
              <span className="mt-1.5 flex flex-wrap gap-x-2 text-xs text-console-muted">
                <span>{hit.role === 'user' ? 'Kamu' : 'Personal AI'}</span>
                <time dateTime={hit.createdAt}>{dateFormat.format(new Date(hit.createdAt))}</time>
              </span>
            </>
          );
          const row = 'block w-full rounded-md px-4 py-3 text-left hover:bg-console-panel focus-visible:-outline-offset-2';
          return (
            <li key={hit.id}>
              {onSelect ? (
                <button type="button" className={row} onClick={() => onSelect(hit.conversationId)}>{item}</button>
              ) : (
                <Link href={`/?chat=${hit.conversationId}`} className={row}>{item}</Link>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="px-4 pt-3 text-sm text-console-error">{error}</p>}
      {page.nextOffset !== null && (
        <button type="button" disabled={loadingMore} className={`${workspaceSecondary} m-3`} onClick={() => void loadMore()}>
          {loadingMore ? 'Memuat…' : 'Muat lebih banyak'}
        </button>
      )}
    </section>
  );
}

function SearchResponse({ request, onSelect, onRetry }: {
  request: SearchRequest;
  onSelect?: (id: string) => void;
  onRetry: () => void;
}) {
  const result = use(request.outcome);
  if (request.signal.aborted) return null;
  if ('error' in result) {
    return (
      <div className={`${workspacePanel} space-y-3 p-4`}>
        <p role="alert" className="text-sm text-console-error">{result.error}</p>
        <button type="button" className={workspaceSecondary} onClick={onRetry}>Coba lagi</button>
      </div>
    );
  }
  return <HistoryResults initialPage={result.page} request={request} onSelect={onSelect} />;
}

export function HistorySearch({ active = true, onSelect, resultsClassName = '' }: {
  active?: boolean;
  onSelect?: (id: string) => void;
  resultsClassName?: string;
}) {
  const [draft, setDraft] = useState('');
  const [composing, setComposing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [request, setRequest] = useState<SearchRequest | null>(null);
  const query = draft.trim();

  useEffect(() => {
    if (!active || !query || composing) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      const outcome = fetchHistory(query, abort.signal).then(
        (page) => ({ page }),
        (error) => ({ error: errorMessage(error) }),
      );
      setRequest({ query, signal: abort.signal, outcome });
    }, attempt === 0 ? debounceMs : 0);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [active, query, composing, attempt]);

  function updateDraft(value: string) {
    if (value.trim() !== query) {
      setRequest(null);
      setAttempt(0);
    }
    setDraft(value);
  }

  const current = request?.query === query && !request.signal.aborted && !composing ? request : null;
  return (
    <div className="grid min-w-0 gap-3">
      <WorkspaceSearch type="search" aria-label="Kata kunci percakapan" placeholder="Cari kata atau frasa di riwayat…" maxLength={240}
        value={draft} onChange={(event) => updateDraft(event.target.value)}
        onCompositionStart={() => { setComposing(true); setRequest(null); setAttempt(0); }}
        onCompositionEnd={(event) => { setComposing(false); updateDraft(event.currentTarget.value); }} />
      <div className={resultsClassName}>
        {current ? (
          <Suspense fallback={<SearchLoading />}>
            <SearchResponse request={current} onSelect={onSelect} onRetry={() => {
              setRequest(null);
              setAttempt((value) => value + 1);
            }} />
          </Suspense>
        ) : query && !composing ? (
          <p role="status" className="px-1 py-1.5 text-xs text-console-muted">Menunggu selesai mengetik…</p>
        ) : null}
      </div>
    </div>
  );
}
