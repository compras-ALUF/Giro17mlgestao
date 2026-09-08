import { getSales } from '@/lib/tiny';
import type { CollectionId, StoreId } from '@/lib/sales-types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const month = searchParams.get('month') || new Date().toISOString().slice(0, 7);
  const requestedStore = searchParams.get('store') || 'all';
  const requestedCollection = searchParams.get('collection') || 'all';
  const store: StoreId = ['all', 'jardins', 'escritorio', 'jk'].includes(requestedStore)
    ? (requestedStore as StoreId)
    : 'all';
  const collection: CollectionId = requestedCollection === '17' ? '17' : 'all';

  try {
    const result = await getSales(month, store, collection);
    return Response.json(result, { headers: { 'cache-control': 'private, max-age=300' } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Não foi possível consultar as vendas.' },
      { status: 500 },
    );
  }
}
