import {
  clearTinyV3StateCookie,
  exchangeTinyV3AuthorizationCode,
  validateTinyV3State,
} from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

function home(request: Request, result: 'connected' | 'error', message?: string) {
  const url = new URL('/', request.url);
  url.searchParams.set('tinyV3', result);
  if (message) url.searchParams.set('message', message.slice(0, 180));
  return new Response(null, {
    status: 302,
    headers: { location: url.toString(), 'set-cookie': clearTinyV3StateCookie },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error_description') || url.searchParams.get('error');
  if (oauthError) return home(request, 'error', oauthError);
  if (!code || !validateTinyV3State(request.headers.get('cookie'), state)) {
    return home(request, 'error', 'A validação de segurança da autorização expirou. Tente conectar novamente.');
  }
  try {
    await exchangeTinyV3AuthorizationCode(code);
    return home(request, 'connected');
  } catch (error) {
    return home(request, 'error', error instanceof Error ? error.message : 'Falha ao concluir a autorização.');
  }
}
