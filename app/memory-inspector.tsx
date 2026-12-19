import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { formatRetrievedContext, retrievalMethodLabel, retrievalScoreLabel, type RetrievalReport } from '../lib/retrieval/contracts';

const status = {
  used: 'Cuplikan yang relevan ditambahkan ke konteks.',
  empty: 'Belum ada cuplikan relevan yang ditemukan.',
  disabled: 'Pencarian sumber tersimpan dinonaktifkan untuk respons ini.',
  unavailable: 'Pencarian konteks tidak tersedia. Chat menggunakan riwayat saat ini.',
  budget: 'Kandidat dilewati karena sudah ada di pesan atau ruang konteks terbatas.',
};

export function MemoryInspector({ report, prompt, contextEnabled, selection }: {
  report?: RetrievalReport;
  prompt?: string;
  contextEnabled: boolean;
  selection?: { citationId?: string };
}) {
  const selectedSource = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const source = selectedSource.current;
    if (!selection?.citationId || !source?.getClientRects().length || source.closest('[inert]')) return;
    source.focus({ preventScroll: true });
    source.scrollIntoView({ block: 'nearest' });
  }, [selection]);

  if (!report) {
    return (
      <div className="space-y-4 p-4 text-sm leading-6 text-console-muted">
        <p>{contextEnabled
          ? 'Sumber muncul di sini ketika chat memakai konteks.'
          : 'Pencarian konteks sedang nonaktif.'}</p>
        {contextEnabled && (
          <dl className="divide-y divide-console-line border-y border-console-line">
            {[
              ['Memory', 'Fakta yang kamu simpan'],
              ['Knowledge', 'Dokumen rujukan'],
              ['Riwayat', 'Pesan dari percakapan sebelumnya'],
            ].map(([name, description]) => (
              <div key={name} className="py-2.5">
                <dt className="font-medium text-console-text">{name}</dt>
                <dd className="text-xs">{description}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    );
  }

  const context = formatRetrievedContext(report.items);

  return (
    <div className="space-y-4 p-4 text-sm">
      {prompt && (
        <div className="border-l-2 border-console-frame pl-3">
          <p className="mb-1 font-mono text-xs text-console-muted">Pesan sumber</p>
          <p className="line-clamp-3 wrap-anywhere leading-5" title={prompt}>{prompt}</p>
        </div>
      )}
      <p className="leading-5 text-console-muted">{status[report.status]}</p>
      {report.status !== 'disabled' && (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-console-line bg-console-line text-xs">
          {[
            ['Metode', retrievalMethodLabel[report.method]],
            [report.method === 'hybrid' ? 'Kandidat gabungan' : 'Kandidat', report.candidateCount],
            ['Dipakai / top-K', `${report.items.length} / ${report.topK}`],
            ...(report.threshold !== null ? [['Ambang cosine', report.threshold.toFixed(2)]] : []),
            ['Durasi', `${report.durationMs} ms`],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 bg-console-base px-2.5 py-2">
              <dt className="text-console-muted">{label}</dt>
              <dd className="mt-1 wrap-anywhere font-mono font-medium text-console-text">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {report.items.length > 0 && (
        <ol aria-label="Sumber jawaban" className="space-y-2">
          {report.items.map((item) => {
            const selected = item.citationId !== undefined && item.citationId === selection?.citationId;
            return (
              <li key={`${item.kind}:${item.id}`} ref={selected ? selectedSource : undefined} tabIndex={selected ? -1 : undefined}
                className={`rounded-[4px] border bg-console-panel px-3 py-2.5 ${selected ? 'border-console-accent' : 'border-console-line'}`}>
                <p className="wrap-anywhere text-xs font-medium text-console-muted">
                  {item.citationId && <span className="mr-2 font-mono text-console-accent">[{item.citationId}]</span>}
                  {item.kind === 'history' && item.content !== null ? (
                    <a className="text-console-accent hover:underline" href={`/?chat=${item.conversationId}`}>{item.title || 'Percakapan sumber'}</a>
                  ) : item.kind === 'knowledge' && item.content !== null ? (
                    <Link className="text-console-accent hover:underline" href={`/knowledge?document=${item.documentId}`}>{item.title || 'Dokumen knowledge'}</Link>
                  ) : item.kind === 'memory' ? 'Memory' : item.kind === 'knowledge' ? 'Knowledge' : 'Riwayat'} · {item.category} · {retrievalScoreLabel[report.method]} {item.score.toFixed(4)}
                </p>
                <p className="mt-1.5 whitespace-pre-wrap wrap-anywhere leading-5">{item.content ?? 'Cuplikan dihapus.'}</p>
              </li>
            );
          })}
        </ol>
      )}
      {context && (
        <details className="border-t border-console-line pt-3">
          <summary className="cursor-pointer text-xs font-medium text-console-accent">Cuplikan konteks yang dikirim</summary>
          <pre className="mt-2 whitespace-pre-wrap wrap-anywhere rounded-[4px] bg-console-panel p-3 text-xs">{context.trim()}</pre>
        </details>
      )}
    </div>
  );
}
