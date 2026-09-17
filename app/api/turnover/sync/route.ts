import { syncTurnoverSlice } from '@/lib/turnover';
import type { TurnoverStoreId } from '@/lib/turnover-types';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const payload = await request.json() as { store?: TurnoverStoreId; month?: string; force?: boolean };
  if (!payload || !['jardins', 'escritorio', 'jk'].includes(payload.store || '') || !/^\d{4}-(0[1-9]|1[0-2])$/.test(payload.month || '')) {
    return Response.json({ error: 'Loja ou mês inválido.' }, { status: 400 });
  }
  try {
    const result = await syncTurnoverSlice(
      payload.store as 'jardins' | 'escritorio' | 'jk',
      payload.month as string,
      Boolean(payload.force),
    );
    return Response.json({ updatedAt: result.updatedAt, warnings: result.warnings });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Falha ao sincronizar o período.' }, { status: 500 });
  }
}
