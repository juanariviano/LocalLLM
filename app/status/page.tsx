import { readHealth } from '../../lib/health';
import { ChatIcon } from '../chat-icon';
import { WorkspacePage, WorkspaceStatus, workspacePanel } from '../workspace-ui';

export const dynamic = 'force-dynamic';

export default async function StatusPage() {
  const health = await readHealth();
  const services = [
    { name: 'Ollama', icon: 'message', value: health.ollamaVersion, purpose: 'Menjalankan model lokal.' },
    { name: 'PostgreSQL', icon: 'knowledge', value: health.postgres ? 'Terhubung' : null, purpose: 'Menyimpan chat, memory, dan knowledge.' },
    { name: 'pgvector', icon: 'search', value: health.vectorVersion, purpose: 'Mencari sumber berdasarkan kemiripan.' },
  ] as const;
  const available = services.filter(({ value }) => value !== null).length;

  return (
    <WorkspacePage title="Status layanan" description={`${available} dari ${services.length} layanan lokal tersedia.`}>
      <section aria-label="Layanan lokal" className={`${workspacePanel} overflow-hidden`}>
        <header className="flex justify-between gap-3 bg-console-panel px-4 py-2.5 text-xs font-medium text-console-muted sm:px-5">
          <span>Layanan</span><span>Status koneksi</span>
        </header>
        <ul className="divide-y divide-console-line">
          {services.map(({ name, icon, value, purpose }) => (
            <li key={name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-console-accent-soft text-console-accent"><ChatIcon name={icon} /></span>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold">{name}</h2>
                  <p className="mt-0.5 text-xs text-console-muted">{purpose}</p>
                </div>
              </div>
              <WorkspaceStatus online={value !== null}>{value ?? 'Tidak tersedia'}</WorkspaceStatus>
            </li>
          ))}
        </ul>
      </section>
    </WorkspacePage>
  );
}
