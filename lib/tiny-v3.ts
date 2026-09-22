import { env } from 'cloudflare:workers';
import { readPersistentCache, writePersistentCache, writePersistentCacheRequired } from './persistent-cache';

const AUTH_URL = 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth';
const TOKEN_URL = 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token';
const API_URL = 'https://api.tiny.com.br/public-api/v3';
const DEFAULT_CALLBACK = 'https://giro-de-estoque-aluf.compras766500.chatgpt.site/api/tiny-v3/jardins/callback';

export type TinyV3Store = 'jardins' | 'jk';

type TinyV3Environment = {
  TINY_V3_JARDINS_CLIENT_ID?: string;
  TINY_V3_JARDINS_CLIENT_SECRET?: string;
  TINY_V3_JARDINS_REDIRECT_URI?: string;
  TINY_V3_JARDINS_DEPOSIT_ID?: string;
  TINY_V3_JK_CLIENT_ID?: string;
  TINY_V3_JK_CLIENT_SECRET?: string;
  TINY_V3_JK_REDIRECT_URI?: string;
  TINY_V3_JK_DEPOSIT_ID?: string;
};

type OAuthToken = {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  refreshExpiresAt: number;
  connectedAt: string;
};

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  error?: string;
  error_description?: string;
};

export type TinyV3Deposit = {
  id: number;
  descricao: string;
  tipo?: string;
  desconsideraSaldo?: boolean;
  padrao?: boolean;
};

export class TinyV3ConfigurationError extends Error {}
export class TinyV3AuthorizationError extends Error {}

type ProbeStep = 'depositos' | 'produtos' | 'estoque';
type ProbeChecks = Record<ProbeStep, number | null>;
type SafeDiagnostic = {
  checkedAt: string;
  step: ProbeStep | 'oauth';
  httpStatus: number | null;
  checks: ProbeChecks;
  reason: string;
};

class TinyV3ProbeError extends TinyV3AuthorizationError {
  constructor(readonly diagnostic: SafeDiagnostic) {
    super(diagnostic.reason);
  }
}

const diagnosticKey = (store: TinyV3Store) => `tiny-v3-oauth-diagnostic:${store}`;
const blankChecks = (): ProbeChecks => ({ depositos: null, produtos: null, estoque: null });

function httpStatusFromError(error: unknown) {
  if (error instanceof TinyV3HttpError) return error.status;
  const match = error instanceof Error ? error.message.match(/HTTP (\d{3})/) : null;
  return match ? Number(match[1]) : null;
}

class TinyV3HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

function probeFailure(step: ProbeStep, status: number | null, checks: ProbeChecks): SafeDiagnostic {
  const label = { depositos: 'Depósitos', produtos: 'Produtos', estoque: 'lançamentos de Estoque' }[step];
  return {
    checkedAt: new Date().toISOString(), step, httpStatus: status, checks: { ...checks },
    reason: `A consulta de ${label} da API V3 falhou${status ? ` (HTTP ${status})` : ''}. Confirme a conta Jardins e as permissões de leitura do aplicativo na Olist.`,
  };
}

type TinyV3Requester = <T>(path: string, search?: URLSearchParams) => Promise<T>;

async function probeGiroQueries(store: TinyV3Store, request: TinyV3Requester) {
  const checks = blankChecks();
  const check = async <T>(step: ProbeStep, path: string, search?: URLSearchParams) => {
    try {
      const result = await request<T>(path, search);
      checks[step] = 200;
      return result;
    } catch (error) {
      const status = httpStatusFromError(error);
      checks[step] = status;
      throw new TinyV3ProbeError(probeFailure(step, status, checks));
    }
  };
  const deposits = await check<TinyV3Deposit[]>('depositos', '/depositos');
  const deposit = selectTinyV3Deposit(store, deposits);
  if (!deposit) throw new TinyV3ProbeError(probeFailure('depositos', 200, checks));
  const products = await check<{ itens?: Array<{ id?: number; tipoVariacao?: string | null }> }>(
    'produtos', '/produtos', new URLSearchParams({ situacao: 'A', limit: '100', offset: '0' }),
  );
  const sample = products.itens?.find((item) => Number.isFinite(item.id) && item.tipoVariacao !== 'P');
  if (!sample?.id) {
    throw new TinyV3ProbeError({
      checkedAt: new Date().toISOString(), step: 'estoque', httpStatus: null, checks,
      reason: 'Produtos respondeu HTTP 200, mas não retornou uma variante ativa para testar os lançamentos de Estoque.',
    });
  }
  await check<unknown>(
    'estoque', `/estoque/${sample.id}/logs-movimentacao`,
    new URLSearchParams({
      dataInicio: '2020-01-01', dataFim: new Date().toISOString().slice(0, 10),
      idDeposito: String(deposit.id), limit: '1', offset: '0',
    }),
  );
  return { checks, deposit };
}

async function requestWithAccessToken<T>(accessToken: string, path: string, search?: URLSearchParams): Promise<T> {
  const url = new URL(`${API_URL}${path}`);
  if (search) search.forEach((value, key) => url.searchParams.append(key, value));
  const response = await fetch(url, { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' } });
  if (response.status !== 200) throw new TinyV3HttpError(response.status);
  return response.json() as Promise<T>;
}

export async function saveTinyV3Diagnostic(store: TinyV3Store, error: unknown) {
  const diagnostic = error instanceof TinyV3ProbeError ? error.diagnostic : {
    checkedAt: new Date().toISOString(), step: 'oauth' as const,
    httpStatus: httpStatusFromError(error), checks: blankChecks(),
    reason: error instanceof TinyV3AuthorizationError ? error.message : 'A autorização OAuth2 não foi concluída.',
  };
  await writePersistentCache(diagnosticKey(store), diagnostic);
  return diagnostic;
}

export async function getTinyV3Diagnostic(store: TinyV3Store) {
  return readPersistentCache<SafeDiagnostic>(diagnosticKey(store));
}

function tokenClientMatches(token: string, clientId: string) {
  try {
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { azp?: string };
    return claims.azp === clientId;
  } catch {
    // Opaque access tokens cannot be inspected locally.
    return true;
  }
}

const storeLabel = (store: TinyV3Store) => store === 'jardins' ? 'Jardins' : 'JK';
const tokenKey = (store: TinyV3Store) => `tiny-v3-oauth:${store}`;
const stateCookie = (store: TinyV3Store) => `tiny_v3_${store}_state`;

function configuration(store: TinyV3Store) {
  const values = env as unknown as TinyV3Environment;
  const prefix = store === 'jardins' ? 'TINY_V3_JARDINS' : 'TINY_V3_JK';
  const clientId = values[`${prefix}_CLIENT_ID` as keyof TinyV3Environment]?.trim() || '';
  const clientSecret = values[`${prefix}_CLIENT_SECRET` as keyof TinyV3Environment]?.trim() || '';
  const redirectUri = values[`${prefix}_REDIRECT_URI` as keyof TinyV3Environment]?.trim() || DEFAULT_CALLBACK;
  const depositId = Number(values[`${prefix}_DEPOSIT_ID` as keyof TinyV3Environment] || '') || null;
  return { clientId, clientSecret, redirectUri, depositId };
}

export function tinyV3IsConfigured(store: TinyV3Store) {
  const config = configuration(store);
  return Boolean(config.clientId && config.clientSecret);
}

function requireConfiguration(store: TinyV3Store) {
  const config = configuration(store);
  if (!config.clientId || !config.clientSecret) {
    throw new TinyV3ConfigurationError(`A integração Tiny V3 de ${storeLabel(store)} ainda não possui Client ID e Client Secret completos.`);
  }
  return config;
}

function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createTinyV3Authorization(store: TinyV3Store, forceConsent = false) {
  const { clientId, redirectUri } = requireConfiguration(store);
  const state = randomState();
  const url = new URL(AUTH_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'openid');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  if (forceConsent) url.searchParams.set('prompt', 'login consent');
  const cookie = `${stateCookie(store)}=${state}; Path=/api/tiny-v3; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
  return { url: url.toString(), cookie };
}

function stateMatches(cookieHeader: string | null, state: string | null, store: TinyV3Store) {
  const match = cookieHeader?.match(new RegExp(`(?:^|;\\s*)${stateCookie(store)}=([^;]+)`));
  return Boolean(state && match?.[1] && state === match[1]);
}

export function identifyTinyV3AuthorizationStore(cookieHeader: string | null, state: string | null) {
  return (['jk', 'jardins'] as const).find((store) => stateMatches(cookieHeader, state, store)) || null;
}

export function clearTinyV3StateCookie(store: TinyV3Store) {
  return `${stateCookie(store)}=; Path=/api/tiny-v3; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function requestToken(parameters: URLSearchParams) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: parameters,
  });
  const payload = await response.json().catch(() => ({})) as TokenResponse;
  if (!response.ok || !payload.access_token) {
    throw new TinyV3AuthorizationError(`O Tiny recusou a autenticação OAuth2 (HTTP ${response.status}).`);
  }
  return payload;
}

function normalizedToken(payload: TokenResponse, previous?: OAuthToken): OAuthToken {
  const now = Date.now();
  return {
    accessToken: payload.access_token || '',
    refreshToken: payload.refresh_token || previous?.refreshToken || '',
    accessExpiresAt: now + Math.max(60, Number(payload.expires_in) || 14_400) * 1000,
    refreshExpiresAt: now + Math.max(60, Number(payload.refresh_expires_in) || 86_400) * 1000,
    connectedAt: previous?.connectedAt || new Date().toISOString(),
  };
}

export async function exchangeTinyV3AuthorizationCode(store: TinyV3Store, code: string) {
  const { clientId, clientSecret, redirectUri } = requireConfiguration(store);
  const payload = await requestToken(new URLSearchParams({
    grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, code,
  }));
  const token = normalizedToken(payload);
  if (!tokenClientMatches(token.accessToken, clientId)) {
    throw new TinyV3AuthorizationError(`O token recebido não pertence ao aplicativo configurado para ${storeLabel(store)}.`);
  }
  // A new grant is committed only after every API query needed by Giro works.
  if (store === 'jardins') {
    await probeGiroQueries(store, <T>(path: string, search?: URLSearchParams) => requestWithAccessToken<T>(token.accessToken, path, search));
  } else {
    await requestWithAccessToken<TinyV3Deposit[]>(token.accessToken, '/depositos');
  }
  await writePersistentCacheRequired(tokenKey(store), token);
  await writePersistentCache(diagnosticKey(store), null);
  return token;
}

const refreshInFlight = new Map<TinyV3Store, Promise<OAuthToken>>();

async function refreshTinyV3Token(store: TinyV3Store, token: OAuthToken) {
  const running = refreshInFlight.get(store);
  if (running) return running;
  const refresh = (async () => {
    const latest = await readPersistentCache<OAuthToken>(tokenKey(store));
    if (latest?.refreshToken && latest.refreshToken !== token.refreshToken && latest.accessExpiresAt > Date.now() + 60_000) {
      return latest;
    }
    if (!token.refreshToken || token.refreshExpiresAt <= Date.now()) {
      throw new TinyV3AuthorizationError(`A autorização do Tiny V3 expirou. Conecte novamente a conta ${storeLabel(store)}.`);
    }
    const { clientId, clientSecret } = requireConfiguration(store);
    const payload = await requestToken(new URLSearchParams({
      grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: token.refreshToken,
    }));
    const refreshed = normalizedToken(payload, token);
    if (!tokenClientMatches(refreshed.accessToken, clientId)) {
      throw new TinyV3AuthorizationError(`O token renovado não pertence ao aplicativo configurado para ${storeLabel(store)}.`);
    }
    await writePersistentCacheRequired(tokenKey(store), refreshed);
    return refreshed;
  })().finally(() => { refreshInFlight.delete(store); });
  refreshInFlight.set(store, refresh);
  return refresh;
}

async function validAccessToken(store: TinyV3Store, forceRefresh = false) {
  requireConfiguration(store);
  const token = await readPersistentCache<OAuthToken>(tokenKey(store));
  if (!token?.accessToken) throw new TinyV3AuthorizationError(`A conta ${storeLabel(store)} ainda não foi autorizada no Tiny V3.`);
  if (forceRefresh || token.accessExpiresAt <= Date.now() + 60_000) return refreshTinyV3Token(store, token);
  return token;
}

export async function tinyV3Request<T>(store: TinyV3Store, path: string, search?: URLSearchParams): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    const token = await validAccessToken(store, forceRefresh);
    const url = new URL(`${API_URL}${path}`);
    if (search) search.forEach((value, key) => url.searchParams.append(key, value));
    return fetch(url, { headers: { authorization: `Bearer ${token.accessToken}`, accept: 'application/json' } });
  };
  let response = await execute(false);
  if (response.status === 401) response = await execute(true);
  for (let attempt = 0; response.status === 429 && attempt < 2; attempt += 1) {
    const retryAfterSeconds = Number(response.headers.get('retry-after')) || (attempt + 1) * 2;
    await new Promise((resolve) => setTimeout(resolve, Math.min(retryAfterSeconds, 10) * 1000));
    response = await execute(false);
  }
  const responseText = await response.text();
  let payload: T | {
    mensagem?: string;
    message?: string;
    erro?: string;
    error?: string;
    detail?: string;
    detalhes?: string;
  } | null = null;
  try { payload = JSON.parse(responseText) as T; } catch { /* Some gateway errors are plain text or HTML. */ }
  if (!response.ok) {
    if (response.status === 401) {
      throw new TinyV3AuthorizationError(`A API V3 do Tiny recusou a autorização de ${storeLabel(store)} para ${path} (HTTP 401), mesmo após renovar o token. Reautorize a conta correta como administrador.`);
    }
    // Do not forward arbitrary upstream response text; it could contain sensitive data.
    throw new Error(`A API V3 do Tiny respondeu com HTTP ${response.status} em ${path}.`);
  }
  return payload as T;
}

export async function getTinyV3TokenDiagnostic(store: TinyV3Store) {
  const token = await readPersistentCache<OAuthToken>(tokenKey(store));
  if (!token) return { saved: false };
  let claims: Record<string, unknown> = {};
  try {
    const section = token.accessToken.split('.')[1];
    if (section) {
      const parsed = JSON.parse(atob(section.replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
      claims = Object.fromEntries(['iss', 'aud', 'azp', 'scope', 'exp', 'iat'].map((key) => [key, parsed[key]]));
    }
  } catch {
    // Some access tokens are opaque rather than JWTs.
  }
  return {
    saved: true,
    connectedAt: token.connectedAt,
    accessExpiresAt: new Date(token.accessExpiresAt).toISOString(),
    refreshExpiresAt: new Date(token.refreshExpiresAt).toISOString(),
    claims,
  };
}

export async function getTinyV3ConnectionStatus(store: TinyV3Store) {
  const configured = tinyV3IsConfigured(store);
  const token = configured ? await readPersistentCache<OAuthToken>(tokenKey(store)) : null;
  const lastDiagnostic = store === 'jardins' ? await getTinyV3Diagnostic(store) : null;
  if (!configured || !token?.accessToken) return { configured, connected: false, needsReconnect: false, httpStatus: null as number | null, deposit: null as TinyV3Deposit | null, checks: blankChecks(), diagnostic: lastDiagnostic };
  if (token.refreshExpiresAt <= Date.now()) return { configured, connected: false, needsReconnect: true, httpStatus: null as number | null, deposit: null as TinyV3Deposit | null, checks: blankChecks(), diagnostic: lastDiagnostic };
  try {
    if (store === 'jardins') {
      const result = await probeGiroQueries(store, <T>(path: string, search?: URLSearchParams) => tinyV3Request<T>(store, path, search));
      return { configured, connected: true, needsReconnect: false, httpStatus: 200, deposit: result.deposit, checks: result.checks, diagnostic: null };
    }
    const deposits = await tinyV3Request<TinyV3Deposit[]>(store, '/depositos');
    return { configured, connected: true, needsReconnect: false, httpStatus: 200, deposit: selectTinyV3Deposit(store, deposits), checks: { ...blankChecks(), depositos: 200 }, diagnostic: null };
  } catch (error) {
    if (error instanceof TinyV3ProbeError) return { configured, connected: false, needsReconnect: error.diagnostic.httpStatus === 401, httpStatus: error.diagnostic.httpStatus, deposit: null as TinyV3Deposit | null, checks: error.diagnostic.checks, diagnostic: error.diagnostic };
    if (error instanceof TinyV3AuthorizationError) return { configured, connected: false, needsReconnect: true, httpStatus: httpStatusFromError(error), deposit: null as TinyV3Deposit | null, checks: blankChecks(), diagnostic: lastDiagnostic };
    throw error;
  }
}

export function selectTinyV3Deposit(store: TinyV3Store, deposits: TinyV3Deposit[]) {
  const configuredId = configuration(store).depositId;
  if (configuredId) {
    const configured = deposits.find((deposit) => deposit.id === configuredId);
    if (!configured) throw new TinyV3ConfigurationError(`O depósito ${configuredId} configurado para ${storeLabel(store)} não foi encontrado.`);
    return configured;
  }
  const available = deposits.filter((deposit) => !deposit.desconsideraSaldo);
  return available.find((deposit) => deposit.padrao) || available[0] || deposits[0] || null;
}
