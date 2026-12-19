import { z } from 'zod';
import { hasJsonBody, isLocalRequest } from '../../../../lib/local-request';
import { deleteMemoryInput, mutateMemoryInput } from '../../../../lib/memory/contracts';
import { deleteMemory, MemoryError, mutateMemory } from '../../../../lib/memory/store';

export const runtime = 'nodejs';

async function mutate(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
  const { id } = await params;
  const payload = await request.json().catch(() => null);
  const deleting = request.method === 'DELETE';
  const deletion = deleting ? deleteMemoryInput.safeParse(payload) : null;
  const update = deleting ? null : mutateMemoryInput.safeParse(payload);
  if (!z.uuid().safeParse(id).success || (!deletion?.success && !update?.success)) {
    return Response.json({ error: 'Perubahan memory tidak valid.' }, { status: 400 });
  }

  try {
    if (update?.success) {
      return Response.json(await mutateMemory(id, update.data), { headers: { 'Cache-Control': 'no-store' } });
    }
    if (deletion?.success) await deleteMemory(id, deletion.data.revision);
    return new Response(null, { status: 204 });
  } catch (error) {
    const message = error instanceof MemoryError ? error.message : 'Perubahan memory tidak bisa disimpan.';
    return Response.json({ error: message }, { status: error instanceof MemoryError ? error.status : 503 });
  }
}

export const PATCH = mutate;
export const DELETE = mutate;
