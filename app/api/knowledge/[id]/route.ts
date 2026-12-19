import { z } from 'zod';
import { editKnowledgeInput, knowledgeRevision } from '../../../../lib/knowledge/contracts';
import { deleteKnowledge, KnowledgeError, readKnowledge, updateKnowledge } from '../../../../lib/knowledge/store';
import { hasJsonBody, isLocalRequest } from '../../../../lib/local-request';

export const runtime = 'nodejs';

async function handle(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: 'ID dokumen tidak valid.' }, { status: 400 });

  try {
    if (request.method === 'GET') return Response.json(await readKnowledge(id), { headers: { 'Cache-Control': 'no-store' } });
    if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
    const payload = await request.json().catch(() => null);
    if (request.method === 'DELETE') {
      const input = knowledgeRevision.safeParse(payload);
      if (!input.success) return Response.json({ error: 'Versi dokumen tidak valid.' }, { status: 400 });
      await deleteKnowledge(id, input.data.revision);
      return new Response(null, { status: 204 });
    }
    const input = editKnowledgeInput.safeParse(payload);
    if (!input.success) return Response.json({ error: 'Perubahan dokumen tidak valid.' }, { status: 400 });
    return Response.json(await updateKnowledge(id, input.data, request.signal));
  } catch (error) {
    const message = error instanceof KnowledgeError ? error.message : 'Dokumen tidak bisa dibuka atau diubah.';
    return Response.json({ error: message }, { status: error instanceof KnowledgeError ? error.status : 503 });
  }
}

export const GET = handle;
export const PATCH = handle;
export const DELETE = handle;
