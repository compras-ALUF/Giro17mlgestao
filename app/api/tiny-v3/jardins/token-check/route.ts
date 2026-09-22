import { getTinyV3TokenDiagnostic } from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

export async function GET() {
  return Response.json(await getTinyV3TokenDiagnostic('jardins'), {
    headers: { 'cache-control': 'private, no-store' },
  });
}
