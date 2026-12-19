'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Input } from '../../components/ui/input';
import { errorMessage, mutateJson, requestJson } from '../../lib/http-client';
import { settingsInput, type Preferences, type SettingsPage } from '../../lib/settings/contracts';
import { retrievalMethodLabel, vectorRetrievalMethods } from '../../lib/retrieval/contracts';
import { ChatIcon } from '../chat-icon';
import { ThemeSettings } from './theme-settings';
import { WorkspacePage, WorkspaceStatus, WorkspaceToggle, workspaceField, workspacePanel, workspacePrimary, workspaceSecondary } from '../workspace-ui';

const endpoint = '/api/settings';
const settingsSection = 'grid gap-3 p-4 @2xl:grid-cols-[8rem_minmax(0,1fr)] sm:p-5';
const settingsFields = 'grid min-w-0 gap-3 @md:grid-cols-2';
const numericGroups = [
  { title: 'Generasi jawaban', fields: [
    { key: 'contextLength', label: 'Context window (token)', min: 1024, step: 1 },
    { key: 'maxOutputTokens', label: 'Maksimum token jawaban', min: 1, step: 1 },
    { key: 'temperature', label: 'Temperatur', min: 0, max: 2, step: 'any' },
  ] },
  { title: 'Pencarian konteks', fields: [
    { key: 'retrievalTopK', label: 'Top-K pencarian', min: 1, max: 20, step: 1 },
    { key: 'similarityThreshold', label: 'Ambang kemiripan cosine', min: -1, max: 1, step: 'any' },
  ] },
] as const;
const numberFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

export function SettingsWorkspace() {
  const [data, setData] = useState<SettingsPage | null>(null);
  const [draft, setDraft] = useState<Preferences | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void requestJson<SettingsPage>(endpoint, { signal: abort.signal }).then((page) => {
      setData(page);
      setDraft(page.preferences);
    }).catch((error) => {
      if (!abort.signal.aborted) setError(errorMessage(error));
    });
    return () => abort.abort();
  }, []);

  async function refresh() {
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const page = await requestJson<SettingsPage>(endpoint);
      setData(page);
      setDraft(page.preferences);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = settingsInput.safeParse(draft);
    if (!parsed.success) {
      setError(draft && draft.contextLength - draft.maxOutputTokens < 512
        ? 'Sisakan minimal 512 token untuk instruksi dan pesan.' : 'Periksa kembali nilai pengaturan.');
      setNotice('');
      return;
    }

    setWorking(true);
    setError('');
    setNotice('');
    try {
      const saved = await mutateJson<Preferences>(endpoint, 'PATCH', parsed.data);
      setDraft(saved);
      setData((current) => current && { ...current, preferences: saved });
      setNotice('Pengaturan tersimpan untuk pesan berikutnya.');
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  const selectedModel = data?.chatModels.find((model) => model.name === draft?.llmModel);
  const services = data ? [
    { name: 'Ollama', value: data.services.ollamaVersion },
    { name: 'PostgreSQL', value: data.services.postgres ? 'Terhubung' : null },
    { name: 'pgvector', value: data.services.vectorVersion },
  ] : [];

  return (
    <WorkspacePage title="Pengaturan" description="Atur model chat, generasi jawaban, dan pencarian konteks."
      actions={<button type="button" className={workspaceSecondary} disabled={working} onClick={() => void refresh()}><ChatIcon name="retry" /> Muat ulang</button>}>
      <ThemeSettings />
      {error && <p role="alert" className="mb-4 text-sm text-console-error">{error}</p>}
      {notice && <p role="status" className="mb-4 text-sm text-console-accent">{notice}</p>}
      {!data && !error && <p role="status" className="text-sm text-console-muted">Memuat pengaturan…</p>}

      {data && (
        <div className={`grid items-start gap-4 ${draft ? 'xl:grid-cols-[minmax(0,1fr)_17rem]' : ''}`}>
          {draft && (
            <form className={`${workspacePanel} @container min-w-0 divide-y divide-console-line`} onSubmit={save}>
              <section aria-labelledby="models-heading" className={settingsSection}>
                <h2 id="models-heading" className="text-sm font-semibold">Model</h2>
                <div className={settingsFields}>
                  <label className="grid min-w-0 gap-2 text-sm font-medium">Model chat
                    <select className={workspaceField} value={draft.llmModel} disabled={working} onChange={(event) => setDraft({ ...draft, llmModel: event.target.value })}>
                      {!selectedModel && <option value={draft.llmModel}>{draft.llmModel}</option>}
                      {data.chatModels.map(({ name }) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </label>
                  <div className="grid min-w-0 content-start gap-2 text-sm">
                    <span className="font-medium">Model embedding</span>
                    <span className="rounded-xl bg-console-base px-3 py-2.5 wrap-anywhere text-console-muted">{draft.embeddingModel} · {numberFormat.format(data.embeddingDimensions)} dimensi</span>
                  </div>
                </div>
              </section>

              {numericGroups.map(({ title, fields }) => (
                <section key={title} className={settingsSection}>
                  <h2 className="text-sm font-semibold">{title}</h2>
                  <div className={settingsFields}>
                    {fields.map((field) => {
                      const max = field.key === 'contextLength' ? selectedModel?.maxContext ?? undefined
                        : field.key === 'maxOutputTokens' && Number.isFinite(draft.contextLength) ? draft.contextLength - 512
                          : 'max' in field ? field.max : undefined;
                      return (
                        <label key={field.key} className="grid gap-2 text-sm font-medium">{field.label}
                          <Input type="number" required min={field.min} max={max} step={field.step} disabled={working}
                            value={Number.isFinite(draft[field.key]) ? draft[field.key] : ''}
                            onChange={(event) => setDraft({ ...draft, [field.key]: event.currentTarget.valueAsNumber })} />
                        </label>
                      );
                    })}
                  </div>
                </section>
              ))}

              <section aria-labelledby="context-settings-heading" className={settingsSection}>
                <h2 id="context-settings-heading" className="text-sm font-semibold">Memory dan riwayat</h2>
                <div className="-my-2 divide-y divide-console-line">
                  <label className="grid gap-2 py-3 text-sm font-medium">Metode pencarian konteks
                    <select className={workspaceField} value={draft.retrievalMethod} disabled={working}
                      onChange={(event) => setDraft({ ...draft, retrievalMethod: event.target.value === 'hybrid' ? 'hybrid' : 'exact' })}>
                      {vectorRetrievalMethods.map((method) => <option key={method} value={method}>{retrievalMethodLabel[method]}</option>)}
                    </select>
                  </label>
                  <WorkspaceToggle label="Pencarian memory, knowledge, dan riwayat" checked={draft.memoryEnabled} disabled={working}
                    className="py-3" onChange={(event) => setDraft({ ...draft, memoryEnabled: event.target.checked })} />
                  <WorkspaceToggle label="Saran memory otomatis" checked={draft.autoMemoryEnabled} disabled={working}
                    className="py-3" onChange={(event) => setDraft({ ...draft, autoMemoryEnabled: event.target.checked })} />
                </div>
              </section>
              <div className="flex justify-end p-3 sm:px-5">
                <button type="submit" className={workspacePrimary} disabled={working}><ChatIcon name="check" /> Simpan pengaturan</button>
              </div>
            </form>
          )}

          <aside aria-label="Status sistem" className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-1">
            <section className={`${workspacePanel} p-4 sm:p-5`}>
              <h2 className="flex items-center gap-2 font-semibold"><ChatIcon name="activity" className="size-4 text-console-accent" /> Layanan lokal</h2>
              <dl className="mt-2 divide-y divide-console-line text-sm">
                {services.map(({ name, value }) => (
                  <div key={name} className="flex items-center justify-between gap-2 py-2.5">
                    <dt>{name}</dt>
                    <dd><WorkspaceStatus online={value !== null}>{value ?? 'Tidak tersedia'}</WorkspaceStatus></dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className={`${workspacePanel} p-4 sm:p-5`}>
              <h2 className="font-semibold">Inferensi terakhir</h2>
              {data.metrics ? (
                <>
                  <p className="mt-2 text-xs wrap-anywhere text-console-muted">{data.metrics.model ?? 'Model lokal'} · {dateFormat.format(new Date(data.metrics.generatedAt))}</p>
                  <dl className="mt-2 divide-y divide-console-line text-sm">
                    {[
                      ['Kecepatan', data.metrics.tokensPerSecond === undefined ? '—' : `${numberFormat.format(data.metrics.tokensPerSecond)} token/detik`],
                      ['Durasi Ollama', data.metrics.durationMs === undefined ? '—' : `${numberFormat.format(data.metrics.durationMs / 1000)} detik`],
                      ['Token jawaban', data.metrics.outputTokens ?? '—'],
                    ].map(([label, value]) => <div key={label} className="flex justify-between gap-2 py-2"><dt>{label}</dt><dd className="text-right text-console-muted tabular-nums">{value}</dd></div>)}
                  </dl>
                </>
              ) : <p className="mt-3 text-sm text-console-muted">Metrik muncul setelah respons chat selesai.</p>}
              {data.preferences && <p className="mt-3 border-t border-console-line pt-3 text-xs text-console-muted">
                {retrievalMethodLabel[data.preferences.retrievalMethod]} · Full-text riwayat
              </p>}
            </section>
          </aside>
        </div>
      )}
      {data && !draft && <p role="status" className="mt-4 text-sm text-console-muted">Pengaturan tersedia ketika PostgreSQL terhubung dan migrasi sudah diterapkan.</p>}
    </WorkspacePage>
  );
}
