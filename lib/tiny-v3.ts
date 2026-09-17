import { env } from 'cloudflare:workers';
import { readPersistentCache, writePersistentCache } from './persistent-cache';

const AUTH_URL = 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth';
const TOKEN_URL = 'https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token';
const API_URL = 'https://api.tiny.com.br/public-api/v3';
const JARDINS_TOKEN_KEY = 'tiny-v3-oauth:jardins';
const JARDINS_STATE_COOKIE = 'tiny_v3_jardins_state';

type TinyV3Environment = {
  TINY_V3_JARDINS_CLIENT_ID?: string;
  TINY_V3_JARDINS_CLIENT_SECRET?: string;
  TINY_V3_JARDINS_REDIRECT_URI?: string;
  TINY_V3_JARDINS_DEPOSIT_ID?: string;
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

function configuration() {
  const values = env as unknown as TinyV3Environment;
  const clientId = values.TINY_V3_JARDINS_CLIENT_ID?.trim() || '';
  const clientSecret = values.TINY_V3_JARDINS_CLIENT_SECRET?.trim() || '';
  const redirectUri = values.TINY_V3_JARDINS_REDIRECT_URI?.trim()
    || 'https://giro-de-estoque-aluf.compras766500.chatgpt.site/api/tiny-v3/jardins/callback';
  const depositId = Number(values.TINY_V3_JARDINS_DEPOSIT_ID || '') || null;
  return { clientId, clientSecret, redirectUri, depositId };
}

export function tinyV3JardinsIsConfigured() {
  const config = configuration();
  return Boolean(config.clientId && config.clientSecret);
}

function requireConfiguration() {
  const config = configuration();
  if (!config.clientId || !config.clientSecret) {
    throw new TinyV3ConfigurationError('A integração Tiny V3 de Jardins ainda não possui Client ID e Client Secret completos.');
  }
  return config;
}

function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createTinyV3Authorization() {
  const { clientId, redirectUri } = requireConfiguration();
  const state = randomState();
  const url = new URL(AUTH_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'openid');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  const cookie = `${JARDINS_STATE_COOKIE}=${state}; Path=/api/tiny-v3/jardins; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
  return { url: url.toString(), cookie };
}

export function validateTinyV3State(cookieHeader: string | null, state: string | null) {
  const match = cookieHeader?.match(new RegExp(`(?:^|;\\s*)${JARDINS_STATE_COOKIE}=([^;]+)`));
  return Boolean(state && match?.[1] && state === match[1]);
}

export const clearTinyV3StateCookie = `${JARDINS_STATE_COOKIE}=; Path=/api/tiny-v3/jardins; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

async function requestToken(parameters: URLSearchParams) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: parameters,
  });
  const payload = await response.json().catch(() => ({})) as TokenResponse;
  if (!response.ok || !payload.access_token) {
    throw new TinyV3AuthorizationError(payload.error_description || payload.error || `O Tiny recusou a autenticação (HTTP ${response.status}).`);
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

export async function exchangeTinyV3AuthorizationCode(code: string) {
  const { clientId, clientSecret, redirectUri } = requireConfiguration();
  const payload = await requestToken(new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    code,
  }));
  const token = normalizedToken(payload);
  await writePersistentCache(JARDINS_TOKEN_KEY, token);
  return token;
}

let refreshInFlight: Promise<OAuthToken> | null = null;

async function refreshTinyV3Token(token: OAuthToken) {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      if (!token.refreshToken || token.refreshExpiresAt <= Date.now()) {
        throw new TinyV3AuthorizationError('A autorização do Tiny V3 expirou. Conecte novamente a conta Jardins.');
      }
      const { clientId, clientSecret } = requireConfiguration();
      const payload = await requestToken(new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: token.refreshToken,
      }));
      const refreshed = normalizedToken(payload, token);
      await writePersistentCache(JARDINS_TOKEN_KEY, refreshed);
      return refreshed;
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

async function validAccessToken(forceRefresh = false) {
  requireConfiguration();
  const token = await readPersistentCache<OAuthToken>(JARDINS_TOKEN_KEY);
  if (!token?.accessToken) {
    throw new TinyV3AuthorizationError('A conta Jardins ainda não foi autorizada no Tiny V3.');
  }
  if (forceRefresh || token.accessExpiresAt <= Date.now() + 60_000) return refreshTinyV3Token(token);
  return token;
}

export async function tinyV3Request<T>(path: string, search?: URLSearchParams): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    const token = await validAccessToken(forceRefresh);
    const url = new URL(`${API_URL}${path}`);
    if (search) search.forEach((value, key) => url.searchParams.append(key, value));
    return fetch(url, { headers: { authorization: `Bearer ${token.accessToken}`, accept: 'application/json' } });
  };
  let response = await execute(false);
  if (response.status === 401) response = await execute(true);
  const payload = await response.json().catch(() => null) as T | { mensagem?: string } | null;
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'mensagem' in payload ? payload.mensagem : null;
    throw new Error(message || `A API V3 do Tiny respondeu com HTTP ${response.status}.`);
  }
  return payload as T;
}

export async function getTinyV3JardinsConnectionStatus() {
  const configured = tinyV3JardinsIsConfigured();
  const token = configured ? await readPersistentCache<OAuthToken>(JARDINS_TOKEN_KEY) : null;
  if (!configured || !token?.accessToken) {
    return { configured, connected: false, needsReconnect: false, deposit: null as TinyV3Deposit | null };
  }
  if (token.refreshExpiresAt <= Date.now()) {
    return { configured, connected: false, needsReconnect: true, deposit: null as TinyV3Deposit | null };
  }
  try {
    const deposits = await tinyV3Request<TinyV3Deposit[]>('/depositos');
    const selected = selectTinyV3JardinsDeposit(deposits);
    return { configured, connected: true, needsReconnect: false, deposit: selected };
  } catch (error) {
    if (error instanceof TinyV3AuthorizationError) {
      return { configured, connected: false, needsReconnect: true, deposit: null as TinyV3Deposit | null };
    }
    throw error;
  }
}

export function selectTinyV3JardinsDeposit(deposits: TinyV3Deposit[]) {
  const configuredId = configuration().depositId;
  if (configuredId) {
    const configured = deposits.find((deposit) => deposit.id === configuredId);
    if (!configured) throw new TinyV3ConfigurationError(`O depósito ${configuredId} configurado para Jardins não foi encontrado.`);
    return configured;
  }
  const available = deposits.filter((deposit) => !deposit.desconsideraSaldo);
  return available.find((deposit) => deposit.padrao) || available[0] || deposits[0] || null;
}
