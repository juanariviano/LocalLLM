'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { errorMessage, mutateJson, requestJson } from '../../lib/http-client';
import { maxKnowledgeLength, type KnowledgeDocument, type KnowledgeFields, type KnowledgeSummary } from '../../lib/knowledge/contracts';
import { ChatIcon } from '../chat-icon';
import { WorkspacePage, WorkspaceSearch, workspaceDanger, workspaceField, workspacePanel, workspacePrimary as primary, workspaceSecondary, workspaceSubtle as subtle } from '../workspace-ui';

type Page = { documents: KnowledgeSummary[]; nextOffset: number | null };
type Search = { q: string; category: string; mode: 'keyword' | 'semantic' };

const blank: KnowledgeFields = { title: '', content: '', category: 'Umum', source: '' };
const initialSearch: Search = { q: '', category: '', mode: 'keyword' };

export function KnowledgeWorkspace() {
  const query = useSearchParams();
  const linkedDocument = query.get('document');
  const linkedCreate = query.get('new') === '1';
  const linkedMode = query.get('mode') === 'semantic' ? 'semantic' : 'keyword';
  const [documents, setDocuments] = useState<KnowledgeSummary[]>([]);
  const [offset, setOffset] = useState<number | null>(null);
  const [searchForm, setSearchForm] = useState<Search>({ ...initialSearch, mode: linkedMode });
  const [search, setSearch] = useState<Search>({ ...initialSearch, mode: linkedMode });
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showEditor, setShowEditor] = useState(linkedCreate);
  const [mobileDetail, setMobileDetail] = useState(Boolean(linkedDocument) || linkedCreate);
  const [selection, setSelection] = useState(linkedDocument);
  const [preview, setPreview] = useState<KnowledgeDocument | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<{ id: string; message: string } | null>(null);
  const [editing, setEditing] = useState<KnowledgeDocument | null>(null);
  const [fields, setFields] = useState<KnowledgeFields>(blank);
  const titleField = useRef<HTMLInputElement>(null);
  const selectedId = selection ?? documents[0]?.id;
  const document = preview?.id === selectedId ? preview : null;
  const summary = documents.find(({ id }) => id === selectedId);
  const searchUrl = `/api/knowledge?${new URLSearchParams(search)}`;

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    void requestJson<Page>(searchUrl, { signal: abort.signal }).then((page) => {
      setDocuments(page.documents);
      setOffset(page.nextOffset);
    }).catch((error) => {
      if (!abort.signal.aborted) {
        setDocuments([]);
        setOffset(null);
        setError(errorMessage(error));
      }
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [searchUrl, refresh]);

  useEffect(() => {
    setSearchForm({ ...initialSearch, mode: linkedMode });
    setSearch({ ...initialSearch, mode: linkedMode });
  }, [linkedMode]);

  useEffect(() => {
    setSelection(linkedDocument);
    setShowEditor(false);
    setMobileDetail(Boolean(linkedDocument));
  }, [linkedDocument, linkedMode]);

  useEffect(() => {
    if (!linkedCreate) return;
    setEditing(null);
    setFields(blank);
    setShowEditor(true);
    setMobileDetail(true);
    setError('');
    setNotice('');
  }, [linkedCreate]);

  useEffect(() => {
    if (!selectedId) return;
    const abort = new AbortController();
    setPreviewLoading(true);
    setPreviewError(null);
    void requestJson<KnowledgeDocument>(`/api/knowledge/${encodeURIComponent(selectedId)}`, { signal: abort.signal })
      .then((result) => { if (!abort.signal.aborted) setPreview(result); })
      .catch((error) => { if (!abort.signal.aborted) setPreviewError({ id: selectedId, message: errorMessage(error) }); })
      .finally(() => { if (!abort.signal.aborted) setPreviewLoading(false); });
    return () => abort.abort();
  }, [selectedId, refresh]);

  useEffect(() => {
    if (showEditor) titleField.current?.focus();
  }, [showEditor, editing?.id]);

  function closeEditor() {
    setShowEditor(false);
    if (linkedCreate) {
      const url = new URL(window.location.href);
      url.searchParams.delete('new');
      window.history.replaceState(null, '', url);
    }
  }

  function openEditor(document?: KnowledgeDocument) {
    setEditing(document ?? null);
    setFields(document ?? blank);
    setError('');
    setNotice('');
    setMobileDetail(true);
    setShowEditor(true);
  }

  async function save(reembed: boolean) {
    if (working || !fields.title.trim() || !fields.content.trim() || !fields.category.trim()) return;
    setWorking(true);
    setError('');
    setNotice('');
    const { title, content, category, source } = fields;
    try {
      const saved = editing
        ? await mutateJson<{ id: string }>(`/api/knowledge/${editing.id}`, 'PATCH', { title, content, category, source, revision: editing.revision, reembed })
        : await mutateJson<{ id: string }>('/api/knowledge', 'POST', { title, content, category, source });
      if (!editing) {
        setSearchForm({ ...initialSearch, mode: linkedMode });
        setSearch({ ...initialSearch, mode: linkedMode });
      }
      setSelection(saved.id);
      closeEditor();
      setNotice(reembed ? 'Embedding dokumen dibuat ulang.' : 'Dokumen tersimpan.');
      setRefresh((current) => current + 1);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  async function remove(document: Pick<KnowledgeDocument, 'id' | 'title' | 'revision'>) {
    if (!window.confirm(`Hapus dokumen “${document.title}” dan seluruh cuplikannya secara permanen?`)) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      await mutateJson(`/api/knowledge/${document.id}`, 'DELETE', { revision: document.revision });
      if (editing?.id === document.id) closeEditor();
      if (linkedDocument === document.id) {
        const url = new URL(window.location.href);
        url.searchParams.delete('document');
        window.history.replaceState(null, '', url);
      }
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      setSelection(null);
      setMobileDetail(false);
      setNotice('Dokumen dihapus.');
      setRefresh((current) => current + 1);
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
      const page = await requestJson<Page>(`${searchUrl}&offset=${offset}`);
      setDocuments((current) => [...current, ...page.documents.filter((item) => !current.some(({ id }) => id === item.id))]);
      setOffset(page.nextOffset);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSelection(null);
    setSearch(searchForm);
    setRefresh((current) => current + 1);
  }

  const busy = loading || working;
  const ready = Boolean(fields.title.trim() && fields.content.trim() && fields.category.trim());

  return (
    <WorkspacePage title="Knowledge" description="Dokumen lokal yang bisa dirujuk saat menjawab." actions={
      <button type="button" className={primary} disabled={working} onClick={() => openEditor()}><ChatIcon name="plus" /> Tambah dokumen</button>
    }>
      {error && <p role="alert" className="mb-4 text-sm text-console-error">{error}</p>}
      {notice && <p role="status" className="mb-4 text-sm text-console-accent">{notice}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label="Daftar dokumen" className={`${workspacePanel} min-w-0 overflow-hidden ${mobileDetail ? 'hidden lg:block' : ''}`}>
          <form aria-label="Pencarian dokumen" onSubmit={runSearch} className="grid gap-2 p-3 sm:p-4">
            <WorkspaceSearch aria-label="Kueri pencarian" placeholder="Cari dokumen..." value={searchForm.q} maxLength={240}
              onChange={(event) => setSearchForm({ ...searchForm, q: event.target.value })} />
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,max-content)_auto] gap-1.5">
              <Input aria-label="Filter kategori" placeholder="Kategori" value={searchForm.category} maxLength={60}
                onChange={(event) => setSearchForm({ ...searchForm, category: event.target.value })} />
              <select aria-label="Mode pencarian" className={`${workspaceField} max-w-28 px-1.5`} value={searchForm.mode}
                onChange={(event) => setSearchForm({ ...searchForm, mode: event.target.value === 'semantic' ? 'semantic' : 'keyword' })}>
                <option value="keyword">Kata kunci</option>
                <option value="semantic">Semantik</option>
              </select>
              <button type="submit" className={workspaceSecondary} disabled={busy}>Cari</button>
            </div>
          </form>
          <div className="flex justify-between gap-2 bg-console-panel px-4 py-2 text-xs font-medium text-console-muted">
            <span>Dokumen</span><span>Cuplikan</span>
          </div>
          {loading && <p role="status" className="p-4 text-sm text-console-muted">Memuat dokumen…</p>}
          {!loading && !documents.length && <p className="p-4 text-sm text-console-muted">Belum ada dokumen yang cocok.</p>}
          <ul className="divide-y divide-console-line">
            {documents.map((item) => (
              <li key={item.id}>
                <button type="button" aria-pressed={item.id === selectedId} disabled={working}
                  className="flex w-full min-w-0 items-center gap-2.5 px-4 py-3 text-left hover:bg-console-panel aria-pressed:bg-console-accent-soft disabled:opacity-60"
                  onClick={() => {
                    if (showEditor) closeEditor();
                    setSelection(item.id);
                    setMobileDetail(true);
                    setError('');
                  }}>
                  <ChatIcon name="knowledge" className="size-4 text-console-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{item.title}</span>
                    <span className="block truncate text-xs text-console-muted">{item.category}{item.score !== null ? ` · Kemiripan ${item.score.toFixed(4)}` : ''}</span>
                  </span>
                  <span className="text-xs tabular-nums text-console-muted">{item.chunkCount}</span>
                </button>
              </li>
            ))}
          </ul>
          {offset !== null && <button type="button" className={`${subtle} m-2`} disabled={busy} onClick={() => void loadMore()}>Muat lebih banyak</button>}
        </section>

        <section aria-label={showEditor ? 'Editor dokumen' : 'Pratinjau dokumen'}
          className={`${workspacePanel} min-w-0 p-4 sm:p-5 ${mobileDetail ? '' : 'hidden lg:block'}`}>
          <button type="button" className={`${subtle} mb-3 lg:hidden`} disabled={working}
            onClick={() => { if (showEditor) closeEditor(); setMobileDetail(false); }}>
            <ChatIcon name="back" /> Daftar dokumen
          </button>
          {showEditor ? (
            <form className="workspace-enter grid min-w-0 gap-4"
              onSubmit={(event) => { event.preventDefault(); void save(false); }}>
              <h2 className="text-lg font-semibold">{editing ? 'Edit dokumen' : 'Tambah dokumen'}</h2>
              <label className="grid gap-2 text-sm font-medium">Judul
                <Input ref={titleField} required maxLength={160} disabled={working} value={fields.title}
                  onChange={(event) => setFields({ ...fields, title: event.target.value })} />
              </label>
              <div className="grid gap-4 2xl:grid-cols-2">
                <label className="grid gap-2 text-sm font-medium">Kategori
                  <Input required maxLength={60} disabled={working} value={fields.category}
                    onChange={(event) => setFields({ ...fields, category: event.target.value })} />
                </label>
                <label className="grid gap-2 text-sm font-medium">Sumber (opsional)
                  <Input maxLength={500} disabled={working} value={fields.source}
                    onChange={(event) => setFields({ ...fields, source: event.target.value })} />
                </label>
              </div>
              <label className="grid gap-2 text-sm font-medium">Isi dokumen
                <Textarea className="h-auto font-normal" rows={7} required maxLength={maxKnowledgeLength} disabled={working} value={fields.content}
                  onChange={(event) => setFields({ ...fields, content: event.target.value })} />
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className={subtle} disabled={working} onClick={() => { closeEditor(); setError(''); if (!editing) setMobileDetail(false); }}>Batal</button>
                {editing && <button type="button" className={subtle} disabled={working || !ready} onClick={() => void save(true)}>Simpan dan buat ulang embedding</button>}
                <button type="submit" className={primary} disabled={working || !ready}>{working ? 'Menyimpan…' : 'Simpan'}</button>
              </div>
            </form>
          ) : previewError && previewError.id === selectedId ? (
            <p role="alert" className="text-sm text-console-error">{previewError.message}</p>
          ) : !document || previewLoading ? (
            <p role="status" className="text-sm text-console-muted">{selectedId ? 'Memuat pratinjau…' : 'Pilih dokumen untuk membaca isinya.'}</p>
          ) : (
            <div key={document.id} className="workspace-enter">
              <p className="text-xs text-console-muted">Pratinjau dokumen</p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight wrap-anywhere">{document.title}</h2>
              <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-3 rounded-lg bg-console-panel p-3 text-xs">
                <div><dt className="text-console-muted">Kategori</dt><dd className="mt-0.5 font-medium wrap-anywhere">{document.category}</dd></div>
                {document.source && <div className="min-w-0"><dt className="text-console-muted">Sumber</dt><dd className="mt-0.5 font-medium wrap-anywhere">{document.source}</dd></div>}
                {summary && <div><dt className="text-console-muted">Cuplikan</dt><dd className="mt-0.5 font-medium">{summary.chunkCount}</dd></div>}
              </dl>
              <h3 className="mt-5 text-sm font-semibold">Isi dokumen</h3>
              <div className="chat-scroll mt-2 max-h-[48dvh] overflow-y-auto whitespace-pre-wrap wrap-anywhere text-sm leading-6 text-console-muted">{document.content}</div>
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" className={primary} disabled={working} onClick={() => openEditor(document)}>Edit dokumen</button>
                <button type="button" className={workspaceDanger} disabled={working} onClick={() => void remove(document)}>Hapus</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </WorkspacePage>
  );
}
