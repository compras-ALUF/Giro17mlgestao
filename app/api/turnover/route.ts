import { getTurnover } from '@/lib/turnover';
import type { TurnoverStoreId } from '@/lib/turnover-types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const requestedStore = new URL(request.url).searchParams.get('store') || 'all';
  const forceRefresh = new URL(request.url).searchParams.get('refresh') === '1';
  const store: TurnoverStoreId = ['all', 'jardins', 'jk'].includes(requestedStore)
    ? requestedStore as TurnoverStoreId
    : 'all';
  try {
    const result = await getTurnover(store, forceRefresh);
    return Response.json(result, { headers: { 'cache-control': 'private, max-age=300' } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Não foi possível calcular o giro de estoque.' },
      { status: 500 },
    );
  }
}
