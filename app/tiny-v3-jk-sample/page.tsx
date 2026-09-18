import { tinyV3Request } from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

type ProductList = { itens?: Array<{ id?: number; sku?: string; descricao?: string; tipoVariacao?: string }> };

export default async function TinyV3JkSamplePage() {
  let result: unknown;
  try {
    const products = await tinyV3Request<ProductList>('jk', '/produtos', new URLSearchParams({
      nome: 'BOMBER MAZZA', situacao: 'A', limit: '20', offset: '0',
    }));
    const candidate = products.itens?.find((item) => item.id) || null;
    if (!candidate?.id) result = { products, candidate: null };
    else {
      const common = { dataInicio: '2024-01-01', dataFim: new Date().toISOString().slice(0, 10), limit: '100', offset: '0' };
      const [entries, exits, stock] = await Promise.all([
        tinyV3Request<unknown>('jk', `/estoque/${candidate.id}/logs-movimentacao`, new URLSearchParams({ ...common, tipo: 'E' })),
        tinyV3Request<unknown>('jk', `/estoque/${candidate.id}/logs-movimentacao`, new URLSearchParams({ ...common, tipo: 'S' })),
        tinyV3Request<unknown>('jk', `/estoque/${candidate.id}`),
      ]);
      result = { products, candidate, entries, exits, stock };
    }
  } catch (error) {
    result = { error: error instanceof Error ? error.message : 'Falha ao consultar a Tiny V3.' };
  }
  return <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 24 }}>{JSON.stringify(result, null, 2)}</pre>;
}
