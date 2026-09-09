import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const apiCache = sqliteTable('api_cache', {
  key: text('key').primaryKey(),
  payload: text('payload').notNull(),
  updatedAt: integer('updated_at').notNull(),
});
