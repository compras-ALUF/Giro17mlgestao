import { clearTinyV3StateCookie, exchangeTinyV3AuthorizationCode, identifyTinyV3AuthorizationStore } from '@/lib/tiny-v3';

export const dynamic = 'force-dynamic';

function home(request: Request, result: 'connected' | 'error', message?: string, cookie?: string) {
  const url = new URL('/', request.url);
  url.searchParams.set('tinyV3', result);
  if (message) url.searchParams.set('message', message.slice(0, 180));
  return new Response(null, {
    status: 302,
    headers: cookie ? { location: url.toString(), 'set-cookie': cookie } : { location: url.toString() },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error_description') || url.searchParams.get('error');
  const store = identifyTinyV3AuthorizationStore(request.headers.get('cookie'), state);
  if (oauthError) return home(request, 'error', oauthError, store ? clearTinyV3StateCookie(store) : undefined);
  if (!code || !store) {
    return home(request, 'error', 'A validação de segurança da autorização expirou. Tente conectar novamente.');
  }
  try {
    await exchangeTinyV3AuthorizationCode(store, code);
    return home(request, 'connected', undefined, clearTinyV3StateCookie(store));
  } catch (error) {
    return home(request, 'error', error instanceof Error ? error.message : 'Falha ao concluir a autorização.', clearTinyV3StateCookie(store));
  }
}
