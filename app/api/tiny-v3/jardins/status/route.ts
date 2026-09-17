import { getTinyV3JardinsConnectionStatus } from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return Response.json(await getTinyV3JardinsConnectionStatus(), {
      headers: { 'cache-control': 'private, no-store' },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Não foi possível verificar a conexão com o Tiny V3.' },
      { status: 500 },
    );
  }
}
