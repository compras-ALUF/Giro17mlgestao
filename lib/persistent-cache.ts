import { env } from 'cloudflare:workers';

type CacheRow = { payload: string; updated_at: number };

function database() {
  return (env as unknown as { DB?: D1Database }).DB;
}

export async function readPersistentCache<T>(key: string): Promise<T | null> {
  try {
    const db = database();
    if (!db) return null;
    const row = await db.prepare('SELECT payload, updated_at FROM api_cache WHERE key = ?')
      .bind(key)
      .first<CacheRow>();
    return row?.payload ? JSON.parse(row.payload) as T : null;
  } catch {
    return null;
  }
}

export async function writePersistentCache(key: string, value: unknown) {
  try {
    const db = database();
    if (!db) return;
    await db.prepare(`
      INSERT INTO api_cache (key, payload, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).bind(key, JSON.stringify(value), Date.now()).run();
  } catch {
    // The live integration remains available if persistent cache is temporarily unavailable.
  }
}

export async function writePersistentCacheStrict(key: string, value: unknown) {
  const db = database();
  if (!db) throw new Error('Armazenamento da atualização indisponível.');
  try {
    await db.prepare(`
      INSERT INTO api_cache (key, payload, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).bind(key, JSON.stringify(value), Date.now()).run();
  } catch {
    throw new Error('Não foi possível salvar o progresso da atualização.');
  }
}

export async function acquireCacheRefreshLease(key: string, durationMs: number) {
  try {
    const db = database();
    if (!db) return false;
    const now = Date.now();
    const result = await db.prepare(`
      INSERT INTO api_cache (key, payload, updated_at) VALUES (?, '', ?)
      ON CONFLICT(key) DO UPDATE SET updated_at = excluded.updated_at
      WHERE api_cache.updated_at < ?
    `).bind(`refresh-lease:${key}`, now, now - durationMs).run();
    return (result.meta?.changes || 0) > 0;
  } catch {
    return false;
  }
}

export async function writePersistentCacheRequired(key: string, value: unknown) {
  const db = database();
  if (!db) throw new Error('O armazenamento seguro da integração está indisponível.');
  try {
    await db.prepare(`
      INSERT INTO api_cache (key, payload, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).bind(key, JSON.stringify(value), Date.now()).run();
  } catch {
    // Never include the stored value, token, or database error in application logs.
    throw new Error('Não foi possível salvar a autorização no armazenamento seguro.');
  }
}
