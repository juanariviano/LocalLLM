import { z } from 'zod';
import { knowledgeFields } from '../../../lib/knowledge/contracts';
import { createKnowledge, KnowledgeError, listKnowledge } from '../../../lib/knowledge/store';
import { hasJsonBody, isLocalRequest } from '../../../lib/local-request';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const offset = z.coerce.number().int().min(0).max(100_000).safeParse(params.get('offset') ?? 0);
  const query = params.get('q')?.trim() ?? '';
  const category = params.get('category')?.trim() ?? '';
  if (!offset.success || query.length > 240 || category.length > 60) {
    return Response.json({ error: 'Filter knowledge tidak valid.' }, { status: 400 });
  }

  try {
    const result = await listKnowledge(query, category, params.get('mode') === 'semantic', offset.data, request.signal);
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof KnowledgeError ? error.message : 'Daftar knowledge tidak bisa dimuat.';
    return Response.json({ error: message }, { status: error instanceof KnowledgeError ? error.status : 503 });
  }
}

export async function POST(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
  const input = knowledgeFields.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: 'Judul, isi, atau kategori dokumen tidak valid.' }, { status: 400 });
  try {
    return Response.json(await createKnowledge(input.data, request.signal), { status: 201 });
  } catch (error) {
    const message = error instanceof KnowledgeError ? error.message : 'Dokumen tidak bisa disimpan.';
    return Response.json({ error: message }, { status: error instanceof KnowledgeError ? error.status : 503 });
  }
}
