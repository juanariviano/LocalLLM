import { listChatModels } from '../../../lib/ai/models';
import { isLocalRequest } from '../../../lib/local-request';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  try {
    return Response.json({ models: await listChatModels() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Daftar model lokal tidak tersedia. Cek Ollama.' }, { status: 503 });
  }
}
