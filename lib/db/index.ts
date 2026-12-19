import 'server-only';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { databaseUrl } from './connection-string';

const databaseState = globalThis as typeof globalThis & {
  personalAiDatabase?: ReturnType<typeof createDatabase>;
};

function createDatabase() {
  const pool = new Pool({
    connectionString: databaseUrl.parse(process.env.DATABASE_URL),
    connectionTimeoutMillis: 1500,
    statement_timeout: 2000,
    max: 5,
  });
  pool.on('error', () => console.error('An idle PostgreSQL connection closed unexpectedly'));
  return drizzle({ client: pool });
}

export function getDatabase() {
  return (databaseState.personalAiDatabase ??= createDatabase());
}
