import { readHealth } from '../../../lib/health';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const health = await readHealth();
  return Response.json(health, { status: health.ok ? 200 : 503 });
}
