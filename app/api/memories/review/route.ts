import { z } from 'zod';
import { hasJsonBody, isLocalRequest } from '../../../../lib/local-request';
import { reviewAction } from '../../../../lib/memory/review-contracts';
import { configureExtraction, decideSuggestion, processExtraction, readReview } from '../../../../lib/memory/review-store';
import { MemoryError } from '../../../../lib/memory/store';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const offset = z.coerce.number().int().min(0).max(100_000).safeParse(new URL(request.url).searchParams.get('offset') ?? 0);
  if (!offset.success) return Response.json({ error: 'Halaman tinjauan tidak valid.' }, { status: 400 });
  try {
    return Response.json(await readReview(offset.data), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Antrean dan saran belum bisa dimuat.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
  const result = reviewAction.safeParse(await request.json().catch(() => null));
  if (!result.success) return Response.json({ error: 'Tindakan tinjauan tidak valid.' }, { status: 400 });

  const input = result.data;
  try {
    if (input.action === 'configure') {
      await configureExtraction(input.enabled);
      return new Response(null, { status: 204 });
    }
    if (input.action === 'process') return Response.json(await processExtraction(request.signal));
    return Response.json(await decideSuggestion(input.id, input.action === 'approve', request.signal));
  } catch (error) {
    return Response.json({ error: error instanceof MemoryError ? error.message : 'Tindakan tinjauan gagal.' },
      { status: error instanceof MemoryError ? error.status : 503 });
  }
}
