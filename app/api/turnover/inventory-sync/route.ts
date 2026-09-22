import { syncJardinsV3InventoryProduct } from '@/lib/tiny-v3-inventory';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const payload = await request.json() as { product?: string; force?: boolean };
  const product = payload.product?.trim() || '';
  if (!product || product.length > 160) return Response.json({ error: 'Produto inválido.' }, { status: 400 });
  try {
    const result = await syncJardinsV3InventoryProduct(product, Boolean(payload.force));
    return Response.json({ updatedAt: result.updatedAt, warning: result.warning });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Falha ao sincronizar o estoque no Tiny V3.' },
      { status: 500 },
    );
  }
}
