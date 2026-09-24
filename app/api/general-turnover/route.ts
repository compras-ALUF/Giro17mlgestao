import { getGeneralTurnover } from '@/lib/general-turnover';
import type { TurnoverStoreId } from '@/lib/turnover-types';

export const dynamic = 'force-dynamic';

function validDate(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const start = params.get('start') || '';
  const end = params.get('end') || '';
  const store = params.get('store') || 'all';
  const collection = params.get('collection') || 'all';
  if (!validDate(start) || !validDate(end) || start > end ||
    !['all', 'jardins', 'escritorio', 'jk'].includes(store) ||
    !['all', '15', '16', '17', '18', 'other'].includes(collection)) {
    return Response.json({ error: 'Período, loja ou coleção inválidos.' }, { status: 400 });
  }
  try {
    const result = await getGeneralTurnover(
      start, end, store as TurnoverStoreId, collection as 'all' | '15' | '16' | '17' | '18' | 'other',
    );
    return Response.json(result, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Não foi possível calcular o giro geral.' }, { status: 500 });
  }
}
