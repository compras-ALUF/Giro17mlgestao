'use client';

import { useEffect, useState } from 'react';

type CheckResult = { status: number; data: unknown };

export default function TinyV3JardinsCheck() {
  const [connection, setConnection] = useState<CheckResult | null>(null);
  const [sample, setSample] = useState<CheckResult | null>(null);
  const [token, setToken] = useState<CheckResult | null>(null);

  useEffect(() => {
    let live = true;
    async function read(url: string, setter: (value: CheckResult) => void) {
      try {
        const response = await fetch(url, { cache: 'no-store' });
        const data = await response.json();
        if (live) setter({ status: response.status, data });
      } catch (error) {
        if (live) setter({ status: 0, data: { error: error instanceof Error ? error.message : String(error) } });
      }
    }
    void read('/api/tiny-v3/jardins/status', setConnection);
    void read('/api/tiny-v3/jardins/inspect?name=BOMBER%20MAZZA', setSample);
    void read('/api/tiny-v3/jardins/token-check', setToken);
    return () => { live = false; };
  }, []);

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-6 py-10">
      <h1 className="text-2xl font-semibold">Diagnóstico Tiny V3 Jardins</h1>
      <p>Esta página mostra apenas o estado da conexão e um produto de exemplo. Não exibe credenciais.</p>
      <p><a className="text-blue-700 underline" href="/api/tiny-v3/jardins/authorize">Reautorizar Jardins como administrador do Tiny</a></p>
      <section><h2 className="font-semibold">Conexão</h2><pre className="mt-2 overflow-auto rounded-lg bg-gray-100 p-4 text-xs">{JSON.stringify(connection, null, 2) || 'Carregando...'}</pre></section>
      <section><h2 className="font-semibold">Token (sem credenciais)</h2><pre className="mt-2 overflow-auto rounded-lg bg-gray-100 p-4 text-xs">{JSON.stringify(token, null, 2) || 'Carregando...'}</pre></section>
      <section><h2 className="font-semibold">Produto e lançamentos</h2><pre className="mt-2 overflow-auto rounded-lg bg-gray-100 p-4 text-xs">{JSON.stringify(sample, null, 2) || 'Carregando...'}</pre></section>
    </main>
  );
}
