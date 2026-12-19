import { hasJsonBody, isLocalRequest } from '../../../lib/local-request';
import { settingsInput } from '../../../lib/settings/contracts';
import { readSettings, SettingsError, updateSettings } from '../../../lib/settings/store';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  return Response.json(await readSettings(), { headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(request: Request) {
  if (!isLocalRequest(request)) return Response.json({ error: 'Asal permintaan tidak diizinkan.' }, { status: 403 });
  if (!hasJsonBody(request)) return Response.json({ error: 'Gunakan format JSON.' }, { status: 415 });
  const parsed = settingsInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Nilai pengaturan tidak valid.', details: parsed.error.issues.map(({ message, path }) => ({ message, path })) }, { status: 400 });
  try {
    return Response.json(await updateSettings(parsed.data), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof SettingsError ? error.message : 'Pengaturan tidak bisa disimpan.' },
      { status: error instanceof SettingsError ? error.status : 503 });
  }
}
