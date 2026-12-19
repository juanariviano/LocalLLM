import { hasJsonBody, isLocalRequest } from '../../../../lib/local-request';
import { mergeMemoryInput } from '../../../../lib/memory/contracts';
import { mergeMemories, MemoryError } from '../../../../lib/memory/store';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
  const input = mergeMemoryInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: 'Pilih 2–5 memory yang berbeda dan isi versi akhir.' }, { status: 400 });
  try {
    return Response.json(await mergeMemories(input.data, request.signal), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof MemoryError ? error.message : 'Memory tidak bisa digabungkan.';
    return Response.json({ error: message }, { status: error instanceof MemoryError ? error.status : 503 });
  }
}
