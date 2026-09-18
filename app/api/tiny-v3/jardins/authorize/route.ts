import { createTinyV3Authorization } from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const authorization = createTinyV3Authorization('jardins');
    return new Response(null, {
      status: 302,
      headers: { location: authorization.url, 'set-cookie': authorization.cookie },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Não foi possível iniciar a autorização do Tiny V3.';
    return new Response(message, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}
