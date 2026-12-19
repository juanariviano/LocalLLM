import { sql, type SQLWrapper } from 'drizzle-orm';

export function memoryContentKey(content: SQLWrapper | string) {
  return sql`md5(lower(btrim(regexp_replace(${content}, '[[:space:]]+', ' ', 'g'))))`;
}
