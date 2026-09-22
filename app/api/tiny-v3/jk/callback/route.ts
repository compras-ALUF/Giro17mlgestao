import { clearTinyV3StateCookie, exchangeTinyV3AuthorizationCode, identifyTinyV3AuthorizationStore } from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

function home(request: Request, result: 'connected' | 'error', message?: string, clearState = false) {
  const url = new URL('/', request.url);
  url.searchParams.set('tinyV3', result);
  if (message) url.searchParams.set('message', message.slice(0, 180));
  return new Response(null, {
    status: 302,
    headers: clearState
      ? { location: url.toString(), 'set-cookie': clearTinyV3StateCookie('jk') }
      : { location: url.toString() },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error_description') || url.searchParams.get('error');
  const store = identifyTinyV3AuthorizationStore(request.headers.get('cookie'), state);
  if (oauthError) return home(request, 'error', oauthError, store === 'jk');
  if (!code || store !== 'jk') {
    return home(request, 'error', 'A validação de segurança da autorização JK expirou. Tente conectar novamente.');
  }
  try {
    await exchangeTinyV3AuthorizationCode('jk', code);
    return home(request, 'connected', undefined, true);
  } catch (error) {
    return home(request, 'error', error instanceof Error ? error.message : 'Falha ao concluir a autorização da JK.', true);
  }
}
