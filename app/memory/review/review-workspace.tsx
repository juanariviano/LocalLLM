'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { z } from 'zod';
import { errorMessage, mutateJson, requestJson } from '../../../lib/http-client';
import { memoryCategories, memoryCategory } from '../../../lib/memory/contracts';
import type { ReviewPage, reviewAction } from '../../../lib/memory/review-contracts';
import { ChatIcon } from '../../chat-icon';
import { WorkspaceEmpty, WorkspacePage, WorkspaceToggle, workspacePanel, workspacePrimary as primary, workspaceSecondary, workspaceSubtle as subtle } from '../../workspace-ui';

const endpoint = '/api/memories/review';

export function MemoryReview() {
  const [page, setPage] = useState<ReviewPage | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void requestJson<ReviewPage>(endpoint, { signal: abort.signal }).then(setPage).catch((error) => {
      if (!abort.signal.aborted) setError(errorMessage(error));
    });
    return () => abort.abort();
  }, []);

  async function refresh() {
    setBusy(true);
    setError('');
    try {
      setPage(await requestJson<ReviewPage>(endpoint));
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function act(input: z.infer<typeof reviewAction>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (input.action === 'configure') {
        await mutateJson(endpoint, 'POST', input);
        setNotice(input.enabled ? 'Saran otomatis diaktifkan.' : 'Saran otomatis dinonaktifkan.');
      } else if (input.action === 'process') {
        const result = await mutateJson<{ processed: boolean; suggestionCount: number }>(endpoint, 'POST', input);
        setNotice(result.processed ? `${result.suggestionCount} saran dari satu pesan.` : 'Antrean siap diproses kosong.');
      } else {
        const result = await mutateJson<{ approved: boolean; hasEmbedding: boolean }>(endpoint, 'POST', input);
        setNotice(result.approved
          ? result.hasEmbedding ? 'Memory tersimpan.' : 'Memory tersimpan. Embedding bisa dicoba lagi di halaman Memory.'
          : 'Saran ditolak.');
      }
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      try {
        setPage(await requestJson<ReviewPage>(endpoint));
      } catch (error) {
        setError(errorMessage(error));
      }
      setBusy(false);
    }
  }

  async function loadMore() {
    if (!page || page.nextOffset === null) return;
    setBusy(true);
    setError('');
    try {
      const next = await requestJson<ReviewPage>(`${endpoint}?offset=${page.nextOffset}`);
      const known = new Set(page.suggestions.map(({ id }) => id));
      setPage({ ...next, suggestions: [...page.suggestions, ...next.suggestions.filter(({ id }) => !known.has(id))] });
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspacePage title="Tinjauan memory" actions={<Link href="/memory" className={workspaceSecondary}><ChatIcon name="memory" /> Kembali ke Memory</Link>}>
      <section aria-label="Antrean ekstraksi" className={`${workspacePanel} p-4 sm:p-5`}>
        <WorkspaceToggle label="Saran memory otomatis" checked={page?.enabled ?? false} disabled={!page || busy}
          onChange={(event) => void act({ action: 'configure', enabled: event.target.checked })} />
        <p className="mt-2 text-sm text-console-muted">Setelah chat baru selesai, proses antrean di sini. Setujui kutipan yang ingin kamu simpan.</p>
        {page && (
          <dl className="mt-4 grid grid-cols-3 divide-x divide-console-line overflow-hidden rounded-lg border border-console-line bg-console-panel">
            {[
              ['Siap', page.queuedCount], ['Berjalan', page.runningCount], ['Gagal', page.failedCount],
            ].map(([label, count]) => (
              <div key={label} className="px-2.5 py-2.5 sm:px-3">
                <dt className="text-xs text-console-muted">{label}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{count}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={!page?.enabled || !page.queuedCount || busy}
            onClick={() => void act({ action: 'process' })}>Proses satu pesan</button>
          <button type="button" className={workspaceSecondary} disabled={busy} onClick={() => void refresh()}><ChatIcon name="retry" /> Muat ulang antrean</button>
        </div>
      </section>

      {busy && <p role="status" className="mt-4 text-sm text-console-muted">Memproses…</p>}
      {error && <p role="alert" className="mt-4 text-sm text-console-error">{error}</p>}
      {notice && <p role="status" className="mt-4 text-sm text-console-accent">{notice}</p>}

      <div className="mt-6 grid gap-3">
        {page && !page.suggestions.length && <WorkspaceEmpty icon="review">Belum ada saran yang perlu ditinjau.</WorkspaceEmpty>}
        {page?.suggestions.map((suggestion) => {
          const category = memoryCategory.safeParse(suggestion.category);
          return (
            <article key={suggestion.id} className={`${workspacePanel} p-4 sm:p-5`}>
              <p className="text-xs font-medium text-console-muted">{category.success ? memoryCategories[category.data] : suggestion.category} · kepentingan {Math.round(suggestion.importanceScore * 100)}/100</p>
              <blockquote className="mt-3 border-l-2 border-console-accent pl-3 whitespace-pre-wrap wrap-anywhere text-[15px] leading-7">{suggestion.content}</blockquote>
              <Link href={`/?chat=${suggestion.conversationId}`} className="mt-2 inline-block text-sm text-console-accent hover:underline">Percakapan sumber · {suggestion.conversationTitle}</Link>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={primary} disabled={busy} onClick={() => void act({ action: 'approve', id: suggestion.id })}>Setujui</button>
                <button type="button" className={subtle} disabled={busy} onClick={() => void act({ action: 'dismiss', id: suggestion.id })}>Tolak</button>
              </div>
            </article>
          );
        })}
        {page?.nextOffset != null && <button type="button" className={`${subtle} justify-self-center`} disabled={busy} onClick={() => void loadMore()}>Muat lebih banyak</button>}
      </div>
    </WorkspacePage>
  );
}
