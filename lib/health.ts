import 'server-only';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDatabase } from './db';
import { ollamaUrl } from './ai/models';

async function getPostgresStatus() {
  const result = await getDatabase().execute<{ vector_version: string | null }>(sql`
    SELECT (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS vector_version
  `);
  return result.rows[0].vector_version;
}

async function getOllamaVersion() {
  const response = await fetch(`${ollamaUrl}/api/version`, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) {
    throw new Error('Ollama request failed');
  }
  const { version } = z.object({ version: z.string().min(1) }).parse(await response.json());
  return version;
}

export async function readHealth() {
  const [database, ollama] = await Promise.allSettled([getPostgresStatus(), getOllamaVersion()]);
  const postgres = database.status === 'fulfilled';
  const vectorVersion = database.status === 'fulfilled' ? database.value : null;
  const ollamaVersion = ollama.status === 'fulfilled' ? ollama.value : null;

  return {
    ok: postgres && vectorVersion !== null && ollamaVersion !== null,
    postgres,
    vectorVersion,
    ollamaVersion,
  };
}
