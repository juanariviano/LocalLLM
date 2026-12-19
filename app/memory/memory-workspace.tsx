'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { errorMessage, mutateJson, requestJson } from '../../lib/http-client';
import { maxMemoryLength, maxMergeMemories, memoryCategories, memoryCategory, memorySearchMode, type Memory, type MemoryFields, type MemorySearchMode } from '../../lib/memory/contracts';
import { ChatIcon } from '../chat-icon';
import { WorkspaceEmpty, WorkspacePage, WorkspaceSearch, workspaceDanger, workspaceField, workspacePanel, workspacePrimary as primary, workspaceSecondary, workspaceSubtle as subtle } from '../workspace-ui';

type MemoryPage = { memories: Memory[]; nextOffset: number | null };

const emptyFields: MemoryFields = { content: '', category: 'general', importanceScore: 0.5 };
const categoryOptions = Object.entries(memoryCategories);

function fieldsFrom(memory: Memory): MemoryFields {
  const parsed = memoryCategory.safeParse(memory.category);
  return { content: memory.content, category: parsed.success ? parsed.data : 'general', importanceScore: memory.importanceScore };
}

function categoryLabel(value: string) {
  const parsed = memoryCategory.safeParse(value);
  return parsed.success ? memoryCategories[parsed.data] : value;
}

export function MemoryWorkspace() {
  const [items, setItems] = useState<Memory[]>([]);
  const [offset, setOffset] = useState<number | null>(null);
  const query = useSearchParams();
  const archived = query.get('arsip') === '1';
  const linkedCreate = query.get('new') === '1';
  const [queryDraft, setQueryDraft] = useState('');
  const [search, setSearch] = useState<{ query: string; mode: MemorySearchMode }>({ query: '', mode: 'keyword' });
  const [modeDraft, setModeDraft] = useState<MemorySearchMode>('keyword');
  const [category, setCategory] = useState('');
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(linkedCreate);
  const [editing, setEditing] = useState<Memory | null>(null);
  const [selected, setSelected] = useState<Memory[]>([]);
  const [merging, setMerging] = useState(false);
  const [fields, setFields] = useState<MemoryFields>(emptyFields);
  const contentField = useRef<HTMLTextAreaElement>(null);
  const mergeHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (merging) mergeHeading.current?.focus();
    else if (showForm) contentField.current?.focus();
  }, [showForm, editing?.id, merging]);

  const params = new URLSearchParams({ q: search.query, mode: search.mode, archived: String(archived) });
  if (category) params.set('category', category);
  const listUrl = `/api/memories?${params.toString()}`;

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    void requestJson<MemoryPage>(listUrl, { signal: abort.signal }).then((page) => {
      setItems(page.memories);
      setOffset(page.nextOffset);
    }).catch((error) => {
      if (!abort.signal.aborted) {
        setItems([]);
        setOffset(null);
        setError(errorMessage(error));
      }
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [listUrl, reload]);

  useEffect(() => {
    if (linkedCreate) openForm();
    else setShowForm(false);
  }, [linkedCreate]);

  function updateView({ close, archive }: { close?: boolean; archive?: boolean }) {
    const url = new URL(window.location.href);
    if (close) url.searchParams.delete('new');
    if (archive === true) url.searchParams.set('arsip', '1');
    if (archive === false) url.searchParams.delete('arsip');
    window.history.replaceState(null, '', url);
  }

  function openForm(memory?: Memory) {
    setFields(memory ? fieldsFrom(memory) : emptyFields);
    setEditing(memory ?? null);
    setMerging(false);
    setError('');
    setNotice('');
    setShowForm(true);
  }

  function toggleSelected(memory: Memory) {
    setSelected((current) => current.some(({ id }) => id === memory.id)
      ? current.filter(({ id }) => id !== memory.id) : [...current, memory]);
  }

  function openMerge() {
    openForm(selected[0]);
    setEditing(null);
    setMerging(true);
  }

  function submitSearch(query: string, mode: MemorySearchMode) {
    setError('');
    setSearch({ query: query.trim(), mode });
    setReload((current) => current + 1);
  }

  function findSimilar(memory: Memory) {
    const query = memory.content.slice(0, 250);
    setQueryDraft(query);
    setModeDraft('semantic');
    submitSearch(query, 'semantic');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working || !fields.content.trim()) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      let result;
      if (merging) {
        const sources = selected.map(({ id, revision }) => ({ id, revision }));
        result = await mutateJson<{ hasEmbedding: boolean }>('/api/memories/merge', 'POST', { ...fields, sources });
        setSelected([]);
        setMerging(false);
      } else if (editing) {
        result = await mutateJson<{ hasEmbedding: boolean }>(`/api/memories/${editing.id}`, 'PATCH', { action: 'edit', revision: editing.revision, ...fields });
        setSelected((current) => current.filter(({ id }) => id !== editing.id));
      } else {
        result = await mutateJson<{ hasEmbedding: boolean }>('/api/memories', 'POST', fields);
      }
      setShowForm(false);
      updateView({ close: true, archive: !editing ? false : undefined });
      if (!editing) {
        setQueryDraft('');
        setSearch({ query: '', mode: modeDraft });
        setCategory('');
      }
      const summary = merging ? 'Versi akhir aktif. Versi lainnya ada di Arsip.' : 'Memory tersimpan.';
      setNotice(result.hasEmbedding ? summary : `${summary} Embedding bisa dicoba lagi dari daftar.`);
      setReload((current) => current + 1);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  async function change(memory: Memory, action: 'archive' | 'embed' | 'delete') {
    if (working) return;
    if (action === 'delete' && !window.confirm('Hapus memory ini secara permanen? Riwayat chat sumber tetap tersimpan.')) return;
    setWorking(true);
    setError('');
    setNotice('');
    const route = `/api/memories/${memory.id}`;
    try {
      if (action === 'delete') {
        await mutateJson(route, 'DELETE', { revision: memory.revision });
        setNotice('Memory dihapus.');
      } else {
        await mutateJson(route, 'PATCH', { revision: memory.revision, action, isActive: !memory.isActive });
        setNotice(action === 'embed' ? 'Embedding siap.' : memory.isActive ? 'Memory diarsipkan.' : 'Memory dipulihkan.');
      }
      if (editing?.id === memory.id) setShowForm(false);
      setSelected((current) => current.filter(({ id }) => id !== memory.id));
      setReload((current) => current + 1);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  async function loadMore() {
    if (offset === null) return;
    setLoading(true);
    try {
      const page = await requestJson<MemoryPage>(`${listUrl}&offset=${offset}`);
      setItems((current) => [...current, ...page.memories.filter((memory) => !current.some(({ id }) => id === memory.id))]);
      setOffset(page.nextOffset);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  const busy = loading || working;

  return (
    <WorkspacePage title="Memory" description="Kelola fakta, preferensi, dan keputusan yang bisa dipakai saat chat." actions={<>
      <Link href="/memory/review" className={workspaceSecondary}><ChatIcon name="review" /> Tinjauan otomatis</Link>
      <button type="button" className={primary} disabled={working} onClick={() => openForm()}><ChatIcon name="plus" /> Tambah memory</button>
    </>}>

      {showForm && (
        <form onSubmit={save} className={`workspace-enter ${workspacePanel} mb-5 p-4 sm:p-6`}>
          <h2 ref={merging ? mergeHeading : undefined} tabIndex={merging ? -1 : undefined}
            className="text-lg font-semibold">{merging ? 'Pilih atau gabungkan versi memory' : editing ? 'Edit memory' : 'Tambah memory'}</h2>
          {merging && (
            <fieldset className="mt-3 grid gap-2">
              <legend className="mb-2 text-sm text-console-muted">Gunakan salah satu versi atau tulis versi gabungan. Versi lain akan diarsipkan.</legend>
              {selected.map((memory, index) => (
                <div key={memory.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-console-line bg-console-base p-3">
                  <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere text-sm">{memory.content}</p>
                  <button type="button" className={subtle} disabled={working} onClick={() => setFields(fieldsFrom(memory))}>Pakai versi {index + 1}</button>
                </div>
              ))}
            </fieldset>
          )}
          <label className="mt-4 block text-sm font-medium" htmlFor="memory-content">Isi memory</label>
          <Textarea ref={contentField} id="memory-content" className="mt-2" rows={4} required maxLength={maxMemoryLength} disabled={working} value={fields.content}
            onChange={(event) => setFields({ ...fields, content: event.target.value })} />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium">Kategori
              <select className={workspaceField} disabled={working} value={fields.category}
                onChange={(event) => setFields({ ...fields, category: memoryCategory.parse(event.target.value) })}>
                {categoryOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="grid gap-2 text-sm font-medium">Skor kepentingan (0–100)
              <Input type="number" min={0} max={100} required disabled={working} value={Math.round(fields.importanceScore * 100)}
                onChange={(event) => setFields({ ...fields, importanceScore: Number(event.target.value) / 100 })} />
            </label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={subtle} disabled={working} onClick={() => { setShowForm(false); setMerging(false); setError(''); updateView({ close: true }); }}>Batal</button>
            <button type="submit" className={primary} disabled={working || !fields.content.trim()}>{working ? 'Menyimpan…' : merging ? 'Simpan versi akhir' : 'Simpan'}</button>
          </div>
        </form>
      )}

      {error && <p role="alert" className="mt-4 text-sm text-console-error">{error}</p>}
      {notice && <p role="status" className="mt-4 text-sm text-console-accent">{notice}</p>}

      <section aria-label="Pencarian memory" className={`${workspacePanel} mt-4 p-3 sm:p-4`}>
        <div className="mb-3 inline-flex gap-1 rounded-xl border border-console-line bg-console-base p-1">
          {([false, true] as const).map((value) => (
            <button key={String(value)} type="button" className={`${subtle} px-4 aria-pressed:bg-console-accent-soft aria-pressed:text-console-accent`}
              disabled={busy || merging} aria-pressed={archived === value} onClick={() => { updateView({ archive: value }); setNotice(''); setError(''); }}>
              {value ? 'Arsip' : 'Aktif'}
            </button>
          ))}
        </div>
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); if (!busy) submitSearch(queryDraft, modeDraft); }}>
          <WorkspaceSearch aria-label="Cari memory" wrapperClassName="w-full sm:w-auto sm:min-w-40 sm:flex-1" placeholder={modeDraft === 'semantic' ? 'Cari berdasarkan makna…' : 'Cari kata kunci…'} value={queryDraft} maxLength={250} onChange={(event) => setQueryDraft(event.target.value)} />
          <select aria-label="Mode pencarian" className={workspaceField} value={modeDraft} onChange={(event) => setModeDraft(memorySearchMode.parse(event.target.value))}>
            <option value="keyword">Kata kunci</option>
            <option value="semantic">Semantik</option>
          </select>
          <select aria-label="Filter kategori" className={workspaceField} value={category} disabled={busy} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Semua kategori</option>
            {categoryOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <button type="submit" className={workspaceSecondary} disabled={busy}>Cari</button>
        </form>
      </section>

      {!archived && selected.length > 0 && !merging && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-console-line bg-console-accent-soft p-3">
          <span role="status" className="text-sm text-console-muted">{selected.length} memory dipilih</span>
          <button type="button" className={primary} disabled={busy || selected.length < 2} onClick={openMerge}>Bandingkan dan gabungkan</button>
          <button type="button" className={subtle} disabled={working} onClick={() => setSelected([])}>Kosongkan pilihan</button>
        </div>
      )}

      <section aria-label={archived ? 'Daftar arsip memory' : 'Daftar memory'} className={`${workspacePanel} mt-5 overflow-hidden`}>
        <header className="flex items-center justify-between gap-2 bg-console-panel px-4 py-2.5 text-xs font-medium text-console-muted sm:px-5">
          <span>{archived ? 'Arsip memory' : 'Memory tersimpan'}</span>
          <span className="tabular-nums">{items.length}{offset !== null ? '+' : ''}</span>
        </header>
        {loading && <p role="status" className="p-4 text-sm text-console-muted">Memuat memory…</p>}
        {!loading && !items.length && <div className="p-4"><WorkspaceEmpty icon="memory">Belum ada memory di daftar ini.</WorkspaceEmpty></div>}
        <div className="divide-y divide-console-line">
          {items.map((memory) => (
            <article key={memory.id} className="px-4 py-4 sm:px-5">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
                <div className="min-w-0">
                  <p className="whitespace-pre-wrap wrap-anywhere text-[15px] leading-6">{memory.content}</p>
                  {memory.sourceConversationId && (
                    <Link href={`/?chat=${memory.sourceConversationId}`} className="mt-1 inline-block text-sm wrap-anywhere text-console-accent hover:underline">
                      Percakapan sumber{memory.sourceConversationTitle ? ` · ${memory.sourceConversationTitle}` : ''}
                    </Link>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs wrap-anywhere text-console-muted sm:grid sm:content-start">
                  <span className="font-semibold text-console-text">{categoryLabel(memory.category)}</span>
                  <span>Kepentingan {Math.round(memory.importanceScore * 100)}/100</span>
                  <span>{memory.hasEmbedding ? 'Embedding siap' : 'Embedding tertunda'}</span>
                  {memory.score !== null && <span>Kemiripan {memory.score.toFixed(3)}</span>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-0.5">
                {memory.isActive && <label className="inline-flex items-center gap-2 px-2.5 py-1.5 text-sm">
                  <input type="checkbox" className="accent-console-action" checked={selected.some(({ id }) => id === memory.id)}
                    disabled={busy || merging || (selected.length >= maxMergeMemories && !selected.some(({ id }) => id === memory.id))}
                    aria-label={`Bandingkan memory: ${memory.content.slice(0, 80)}`} onChange={() => toggleSelected(memory)} />
                  Pilih
                </label>}
                <button type="button" className={subtle} disabled={busy || merging} onClick={() => findSimilar(memory)}>Cari yang mirip</button>
                <button type="button" className={subtle} disabled={busy || merging} onClick={() => openForm(memory)}>Edit</button>
                <button type="button" className={subtle} disabled={busy || merging} onClick={() => void change(memory, 'archive')}>{memory.isActive ? 'Arsipkan' : 'Pulihkan'}</button>
                {!memory.hasEmbedding && <button type="button" className={subtle} disabled={busy || merging} onClick={() => void change(memory, 'embed')}>Coba embedding lagi</button>}
                <button type="button" className={workspaceDanger} disabled={busy || merging} onClick={() => void change(memory, 'delete')}>Hapus</button>
              </div>
            </article>
          ))}
        </div>
        {offset !== null && <button type="button" className={`${subtle} m-2`} disabled={busy} onClick={() => void loadMore()}>Muat lebih banyak</button>}
      </section>
    </WorkspacePage>
  );
}
