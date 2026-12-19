import { z } from 'zod';
import { isLocalRequest } from '../../../lib/local-request';
import { searchHistory } from '../../../lib/retrieval/history';

export const runtime = 'nodejs';

const pageSize = 20;
const searchInput = z.object({ q: z.string().trim().min(1).max(240), offset: z.coerce.number().int().min(0).max(100_000) });

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const input = searchInput.safeParse({ q: params.get('q'), offset: params.get('offset') ?? 0 });
  if (!input.success) return Response.json({ error: 'Kueri riwayat tidak valid.' }, { status: 400 });

  try {
    const { q, offset } = input.data;
    const { results } = await searchHistory(q, pageSize + 1, offset);
    return Response.json({ results: results.slice(0, pageSize), nextOffset: results.length > pageSize ? offset + pageSize : null },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Riwayat tidak bisa dicari. Cek status PostgreSQL.' }, { status: 503 });
  }
}
