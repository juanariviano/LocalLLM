import { loadEnvConfig } from '@next/env';
import { defineConfig } from 'drizzle-kit';
import { databaseUrl } from './lib/db/connection-string';

loadEnvConfig(process.cwd(), true);

export default defineConfig({
  dialect: 'postgresql',
  schema: './lib/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: databaseUrl.parse(process.env.DATABASE_URL) },
});
