import { z } from 'zod';
import { hasJsonBody, isLocalRequest } from '../../../../lib/local-request';
import { maxConversationTitleLength } from '../../../../lib/chat/contracts';
import { ChatError, deleteConversation, readConversation, renameConversation } from '../../../../lib/chat/store';

export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const { id } = await params;
  const before = new URL(request.url).searchParams.get('before');
  if (!z.uuid().safeParse(id).success || (before !== null && !z.uuid().safeParse(before).success)) {
    return Response.json({ error: 'ID percakapan atau pesan tidak valid.' }, { status: 400 });
  }
  try {
    return Response.json(await readConversation(id, before ?? undefined), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof ChatError ? error.message : 'Percakapan tidak bisa dimuat.';
    return Response.json({ error: message }, { status: error instanceof ChatError ? error.status : 503 });
  }
}

async function mutate(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: 'ID percakapan tidak valid.' }, { status: 400 });
  try {
    if (request.method === 'DELETE') {
      await deleteConversation(id);
      return new Response(null, { status: 204 });
    }
    if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
    const input = z.object({ title: z.string().trim().min(1).max(maxConversationTitleLength) })
      .safeParse(await request.json().catch(() => null));
    if (!input.success) return Response.json({ error: 'Judul percakapan tidak valid.' }, { status: 400 });
    return Response.json(await renameConversation(id, input.data.title));
  } catch (error) {
    return Response.json({ error: error instanceof ChatError ? error.message : 'Perubahan percakapan tidak bisa disimpan.' },
      { status: error instanceof ChatError ? error.status : 503 });
  }
}

export const PATCH = mutate;
export const DELETE = mutate;
