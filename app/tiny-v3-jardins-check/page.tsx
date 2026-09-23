'use client';

import { useCallback, useEffect, useState } from 'react';

type Step = 'depositos' | 'produtos' | 'estoque';
type Diagnostic = {
  checkedAt: string;
  step: Step | 'oauth';
  httpStatus: number | null;
  checks: Record<Step, number | null>;
  reason: string;
};
type Connection = {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  httpStatus: number | null;
  checks: Record<Step, number | null>;
  diagnostic: Diagnostic | null;
};

const steps: Array<{ key: Step; label: string; path: string }> = [
  { key: 'depositos', label: 'Depósitos', path: '/public-api/v3/depositos' },
  { key: 'produtos', label: 'Produtos', path: '/public-api/v3/produtos' },
  { key: 'estoque', label: 'Lançamentos de estoque', path: '/public-api/v3/estoque/{id}/logs-movimentacao' },
];

export default function TinyV3JardinsCheck() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const check = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/tiny-v3/jardins/status', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Não foi possível consultar o estado da integração (HTTP ${response.status}).`);
      setConnection(await response.json() as Connection);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao consultar a integração.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void check(); }, [check]);

  const synchronized = connection?.connected && steps.every(({ key }) => connection.checks[key] === 200);
  const diagnostic = connection?.diagnostic;
  const ticket = diagnostic ? [
    'Integração: Tiny/Olist API V3 — Jardins',
    `Data do teste: ${new Date(diagnostic.checkedAt).toLocaleString('pt-BR')}`,
    `Etapa com falha: ${diagnostic.step}`,
    `HTTP: ${diagnostic.httpStatus ?? 'não disponível'}`,
    ...steps.map(({ key, path }) => `${path}: ${diagnostic.checks[key] ?? 'não testado'}`),
    'OAuth2: token armazenado somente após os testes da conexão V3 funcionarem.',
    'Nenhum Access Token, Refresh Token ou Client Secret está incluído neste diagnóstico.',
  ].join('\n') : '';

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-5 py-10 text-[#202321] sm:px-8">
      <div className="space-y-2">
        <a className="text-sm underline" href="/">← Voltar ao Giro de Estoque</a>
        <h1 className="text-2xl font-semibold">Conexão Tiny Jardins</h1>
        <p className="text-sm text-[#555a55]">Esta conexão V3 está disponível para diagnóstico, mas o Giro usa atualmente as entradas e saídas da planilha Google Sheets. A falha desta conexão não bloqueia o Giro.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <a className="inline-flex min-h-11 items-center rounded-full bg-[#202321] px-5 text-sm font-semibold text-white" href="/api/tiny-v3/jardins/authorize">
          Reconectar Tiny Jardins
        </a>
        <button className="min-h-11 rounded-full border border-[#c5c9c2] px-5 text-sm font-medium" onClick={() => void check()} disabled={loading}>
          {loading ? 'Verificando…' : 'Verificar novamente'}
        </button>
      </div>

      <section className={`rounded-2xl border p-5 ${synchronized ? 'border-green-300 bg-green-50' : 'border-amber-300 bg-amber-50'}`} aria-live="polite">
        <h2 className="text-lg font-semibold">{loading ? 'Testando conexão…' : synchronized ? 'Tiny sincronizado' : 'Tiny não sincronizado'}</h2>
        <p className="mt-1 text-sm">
          {synchronized
            ? 'Depósitos, Produtos e lançamentos de Estoque responderam HTTP 200. O Giro continua usando as entradas e saídas da planilha.'
            : 'A conexão V3 não está pronta, mas as entradas e saídas do Giro são lidas da planilha Google Sheets.'}
        </p>
        {error ? <p className="mt-2 text-sm text-red-700" role="alert">{error}</p> : null}
      </section>

      <section className="rounded-2xl border border-[#d9ddd7] p-5">
        <h2 className="font-semibold">Testes da conexão V3</h2>
        <div className="mt-3 divide-y divide-[#e7e9e5]">
          {steps.map(({ key, label, path }) => (
            <div className="flex flex-wrap justify-between gap-2 py-3 text-sm" key={key}>
              <div><span className="font-medium">{label}</span><span className="ml-2 text-[#616761]">{path}</span></div>
              <span className={connection?.checks[key] === 200 ? 'font-semibold text-green-700' : 'font-semibold text-amber-800'}>
                {connection?.checks[key] ? `HTTP ${connection.checks[key]}` : 'Não concluído'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {!synchronized && diagnostic ? (
        <section className="rounded-2xl border border-[#e2c5bf] bg-[#fff7f5] p-5">
          <h2 className="font-semibold">Diagnóstico técnico para chamado na Olist</h2>
          <p className="mt-2 text-sm">{diagnostic.reason}</p>
          <pre className="mt-4 overflow-x-auto whitespace-pre-wrap rounded-lg bg-white p-4 text-sm">{ticket}</pre>
        </section>
      ) : null}
    </main>
  );
}
