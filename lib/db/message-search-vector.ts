import { sql, type SQLWrapper } from 'drizzle-orm';

export function messageSearchVector(content: SQLWrapper) {
  return sql`to_tsvector('simple'::regconfig, ${content})`;
}
