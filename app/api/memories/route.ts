import { z } from 'zod';
import { hasJsonBody, isLocalRequest } from '../../../lib/local-request';
import { createMemoryInput, memoryCategory, memorySearchMode } from '../../../lib/memory/contracts';
import { createMemory, listMemories, MemoryError } from '../../../lib/memory/store';

export const runtime = 'nodejs';

const hideCache = { 'Cache-Control': 'no-store' };
const filters = z.object({
  query: z.string().trim().max(250), category: memoryCategory.optional(), mode: memorySearchMode,
  archived: z.boolean(), offset: z.coerce.number().int().min(0).max(100_000),
});

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const parsed = filters.safeParse({
    query: params.get('q') ?? '', category: params.get('category') ?? undefined, mode: params.get('mode') ?? 'keyword',
    archived: params.get('archived') === 'true', offset: params.get('offset') ?? 0,
  });
  if (!parsed.success) return Response.json({ error: 'Filter memory tidak valid.' }, { status: 400 });
  try {
    return Response.json(await listMemories(parsed.data, request.signal), { headers: hideCache });
  } catch (error) {
    const message = error instanceof MemoryError ? error.message : 'Daftar memory tidak bisa dimuat. Cek status PostgreSQL.';
    return Response.json({ error: message }, { status: error instanceof MemoryError ? error.status : 503 });
  }
}

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
  const input = createMemoryInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: 'Isi, kategori, atau skor memory tidak valid.' }, { status: 400 });
  try {
    return Response.json(await createMemory(input.data), { status: 201, headers: hideCache });
  } catch (error) {
    const message = error instanceof MemoryError ? error.message : 'Memory tidak bisa disimpan.';
    return Response.json({ error: message }, { status: error instanceof MemoryError ? error.status : 503 });
  }
}
