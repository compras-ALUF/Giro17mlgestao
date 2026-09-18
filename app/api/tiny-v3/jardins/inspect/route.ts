import { tinyV3Request } from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

type ProductList = {
  itens?: Array<{ id?: number; sku?: string; descricao?: string; tipoVariacao?: string }>;
};

export async function GET(request: Request) {
  const name = new URL(request.url).searchParams.get('name')?.trim() || 'BOMBER MAZZA';
  try {
    const products = await tinyV3Request<ProductList>('jardins', '/produtos', new URLSearchParams({
      nome: name,
      situacao: 'A',
      limit: '20',
      offset: '0',
    }));
    const candidate = products.itens?.find((item) => item.id) || null;
    if (!candidate?.id) return Response.json({ products, candidate: null });
    const common = { dataInicio: '2024-01-01', dataFim: new Date().toISOString().slice(0, 10), limit: '100', offset: '0' };
    const [entries, exits, stock] = await Promise.all([
      tinyV3Request<unknown>('jardins', `/estoque/${candidate.id}/logs-movimentacao`, new URLSearchParams({ ...common, tipo: 'E' })),
      tinyV3Request<unknown>('jardins', `/estoque/${candidate.id}/logs-movimentacao`, new URLSearchParams({ ...common, tipo: 'S' })),
      tinyV3Request<unknown>('jardins', `/estoque/${candidate.id}`),
    ]);
    return Response.json({ products, candidate, entries, exits, stock }, {
      headers: { 'cache-control': 'private, no-store' },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Não foi possível inspecionar a API V3.' },
      { status: 500 },
    );
  }
}
