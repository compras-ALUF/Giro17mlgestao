import { getSales } from '@/lib/tiny';
import { acquireCacheRefreshLease, readPersistentCache, writePersistentCache } from '@/lib/persistent-cache';
import type { CollectionId, SalesResponse, StoreId } from '@/lib/sales-types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const month = searchParams.get('month') || new Date().toISOString().slice(0, 7);
  const requestedStore = searchParams.get('store') || 'all';
  const requestedCollection = searchParams.get('collection') || 'all';
  const store: StoreId = ['all', 'jardins', 'escritorio', 'jk'].includes(requestedStore)
    ? (requestedStore as StoreId)
    : 'all';
  const collection: CollectionId = ['15', '16', '17', '18'].includes(requestedCollection)
    ? requestedCollection as CollectionId : 'all';
  // Keep a separate cache namespace because this endpoint now exposes C17 only.
  const key = `sales-summary:c17:v1:${month}:${store}`;
  const refresh = searchParams.get('refresh') === '1';
  const background = searchParams.get('background') === '1';

  try {
    const saved = await readPersistentCache<SalesResponse>(key);
    const currentMonth = new Date().toISOString().slice(0, 7);
    const freshness = month === currentMonth ? 15 * 60_000 : 24 * 60 * 60_000;
    if (!refresh && saved) {
      const stale = Date.now() - Date.parse(saved.updatedAt) >= freshness;
      return Response.json(saved, { headers: {
        'cache-control': 'private, max-age=60',
        ...(stale ? { 'x-sales-stale': '1' } : {}),
      } });
    }
    if (background && !(await acquireCacheRefreshLease(key, 10 * 60_000))) {
      return new Response(null, { status: 202 });
    }
    const result = await getSales(month, store, collection);
    // Partial Tiny responses must not replace the last complete snapshot.
    if (result.warnings?.length && saved) {
      return Response.json({ ...saved, warnings: result.warnings }, { headers: { 'cache-control': 'private, max-age=60' } });
    }
    if (!result.warnings?.length) await writePersistentCache(key, result);
    return Response.json(result, { headers: { 'cache-control': 'private, max-age=300' } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Não foi possível consultar as vendas.' },
      { status: 500 },
    );
  }
}
