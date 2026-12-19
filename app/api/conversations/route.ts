import { z } from 'zod';
import { isLocalRequest } from '../../../lib/local-request';
import { listConversations } from '../../../lib/chat/store';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const offset = z.coerce.number().int().min(0).max(100_000).safeParse(new URL(request.url).searchParams.get('offset') ?? 0);
  if (!offset.success) return Response.json({ error: 'Halaman riwayat tidak valid.' }, { status: 400 });
  try {
    return Response.json(await listConversations(offset.data), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Riwayat tidak bisa dimuat. Cek status PostgreSQL.' }, { status: 503 });
  }
}
