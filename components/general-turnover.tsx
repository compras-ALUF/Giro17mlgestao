'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import type { GeneralTurnoverResponse } from '@/lib/general-turnover';
import type { TurnoverStoreId } from '@/lib/turnover-types';

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function todayKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthStartKey() {
  return `${todayKey().slice(0, 7)}-01`;
}

type Filters = {
  start: string;
  end: string;
  store: TurnoverStoreId;
  mode: 'general' | 'collection';
  collection: '15' | '16' | '17' | '18' | 'other';
};

export function GeneralTurnover({ active }: { active: boolean }) {
  const [filters, setFilters] = useState<Filters>({
    start: monthStartKey(),
    end: todayKey(),
    store: 'all',
    mode: 'general',
    collection: '17',
  });
  const [data, setData] = useState<GeneralTurnoverResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const appliedFilters = useRef<Filters | null>(null);

  const load = useCallback(async (next: Filters) => {
    const id = ++requestId.current;
    appliedFilters.current = { ...next };
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({
        start: next.start,
        end: next.end,
        store: next.store,
        collection: next.mode === 'general' ? 'all' : next.collection,
      });
      const read = async () => {
        const response = await fetch(`/api/general-turnover?${query}`, { cache: 'no-store' });
        const payload = await response.json() as GeneralTurnoverResponse | { error?: string };
        if (!response.ok) throw new Error('error' in payload ? payload.error : 'Não foi possível carregar o giro geral.');
        return payload as GeneralTurnoverResponse;
      };
      let result = await read();
      if (requestId.current !== id) return;
      setData(result);
      setLoaded(true);
      let failed = 0;
      for (const slice of result.pendingSyncs) {
        if (requestId.current !== id) return;
        const response = await fetch('/api/turnover/sync', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(slice),
        });
        if (!response.ok) {
          failed += 1;
          continue;
        }
        result = await read();
        if (requestId.current !== id) return;
        setData(result);
      }
      if (failed) setError(`${failed} período(s) não puderam ser sincronizados. Os resultados podem estar parciais.`);
    } catch (caught) {
      if (requestId.current === id) {
        setLoaded(true);
        setError(caught instanceof Error ? caught.message : 'Não foi possível carregar o giro geral.');
      }
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active || loaded || loading) return;
    const timer = window.setTimeout(() => void load(filters), 0);
    return () => window.clearTimeout(timer);
  }, [active, filters, load, loaded, loading]);

  useEffect(() => {
    if (!active || !loaded || loading) return;
    let stopped = false;
    let refreshing = false;
    const timer = window.setInterval(async () => {
      const selected = appliedFilters.current;
      if (!selected || refreshing) return;
      refreshing = true;
      const id = requestId.current;
      try {
        const query = new URLSearchParams({
          start: selected.start,
          end: selected.end,
          store: selected.store,
          collection: selected.mode === 'general' ? 'all' : selected.collection,
        });
        const response = await fetch(`/api/general-turnover?${query}`, { cache: 'no-store' });
        if (response.ok) {
          const result = await response.json() as GeneralTurnoverResponse;
          if (!stopped && requestId.current === id) setData(result);
        }
      } catch {
        // Keep the last successful view and retry on the next interval.
      } finally {
        refreshing = false;
      }
    }, 3 * 60_000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [active, loaded, loading]);

  const invalidPeriod = !filters.start || !filters.end || filters.start > filters.end;
  return (
    <div className="mx-auto max-w-[1480px] px-5 py-7 lg:px-10 lg:py-9">
      <div className="mb-6">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#777b72]">Análise por período</p>
        <h1 className="text-[clamp(2rem,4vw,3.4rem)] font-semibold leading-tight tracking-[-0.05em]">Giro Geral por Período</h1>
        <p className="mt-2 text-sm text-[#666a62]">Todas as coleções entram na visão Geral. A coleção é um filtro opcional.</p>
      </div>

      <section className="grid gap-3 rounded-[1.5rem] border border-[#deded8] bg-white p-5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto] lg:items-end" aria-label="Filtros do giro geral">
        <label className="space-y-1.5 text-sm font-medium text-[#656860]">
          <span>Data inicial</span>
          <Input type="date" value={filters.start} max={filters.end || todayKey()} onChange={(event) => setFilters((current) => ({ ...current, start: event.target.value }))} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-[#656860]">
          <span>Data final</span>
          <Input type="date" value={filters.end} min={filters.start} max={todayKey()} onChange={(event) => setFilters((current) => ({ ...current, end: event.target.value }))} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-[#656860]">
          <span>Loja</span>
          <NativeSelect value={filters.store} onChange={(event) => setFilters((current) => ({ ...current, store: event.target.value as TurnoverStoreId }))}>
            <NativeSelectOption value="all">Todas as lojas</NativeSelectOption>
            <NativeSelectOption value="jardins">Jardins</NativeSelectOption>
            <NativeSelectOption value="jk">JK</NativeSelectOption>
            <NativeSelectOption value="escritorio">E-commerce</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-[#656860]">
          <span>Visualização</span>
          <NativeSelect value={filters.mode} onChange={(event) => setFilters((current) => ({ ...current, mode: event.target.value as Filters['mode'] }))}>
            <NativeSelectOption value="general">Geral</NativeSelectOption>
            <NativeSelectOption value="collection">Por Coleção</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-[#656860]">
          <span>Coleção</span>
          <NativeSelect disabled={filters.mode === 'general'} value={filters.collection} onChange={(event) => setFilters((current) => ({ ...current, collection: event.target.value as Filters['collection'] }))}>
            <NativeSelectOption value="15">Coleção 15</NativeSelectOption>
            <NativeSelectOption value="16">Coleção 16</NativeSelectOption>
            <NativeSelectOption value="17">Coleção 17</NativeSelectOption>
            <NativeSelectOption value="18">Coleção 18</NativeSelectOption>
            <NativeSelectOption value="other">Outras / não identificadas</NativeSelectOption>
          </NativeSelect>
        </label>
        <Button type="button" className="h-10 bg-[#171817] px-4 text-white" disabled={loading || invalidPeriod} onClick={() => void load(filters)}>
          {loading ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <CalendarDays aria-hidden="true" />} Consultar
        </Button>
      </section>
      {invalidPeriod ? <p className="mt-2 text-sm text-[#b42318]">Selecione uma data final igual ou posterior à inicial.</p> : null}
      {error ? <p role="alert" className="mt-4 rounded-xl border border-[#e6b7b2] bg-[#fff3f1] px-4 py-3 text-sm text-[#8c2f28]">{error}</p> : null}
      {data?.pendingSyncs.length ? <p className="mt-4 rounded-xl border border-[#b8d2e8] bg-[#f0f8ff] px-4 py-3 text-sm text-[#285777]">Sincronizando vendas: {data.pendingSyncs.length} período(s) pendente(s). Os números serão atualizados durante a consulta.</p> : null}

      <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Indicadores do giro geral">
        {[
          ['Produtos', data?.summary.products],
          ['Peças vendidas no período', data?.summary.sold],
          ['Estoque atual conhecido', data?.summary.currentStock],
          ['Giro do período', data?.summary.turnoverRate],
          ['Faturamento no período', data?.summary.netRevenue],
        ].map(([label, value], index) => (
          <article key={String(label)} className={`rounded-[1.35rem] border p-5 ${index === 3 ? 'border-[#cde553] bg-[#dffe68]' : 'border-[#deded8] bg-white'}`}>
            <p className="text-sm font-medium text-[#676a63]">{label}</p>
            <p className="mt-5 text-[clamp(1.5rem,2.5vw,2.1rem)] font-semibold tracking-[-0.04em]">
              {loading && !data ? '…' : value == null ? '—' : index === 3 ? `${decimal.format(Number(value))}%` : index === 4 ? currency.format(Number(value)) : integer.format(Number(value))}
            </p>
          </article>
        ))}
      </section>

      <section className="mt-5 overflow-hidden rounded-[1.5rem] border border-[#deded8] bg-white" aria-labelledby="general-turnover-title">
        <div className="border-b border-[#e5e6df] p-5 sm:p-7">
          <h2 id="general-turnover-title" className="text-xl font-semibold">Produtos no período</h2>
          <p className="mt-1 text-sm text-[#74776f]">Produtos com estoque registrado ou vendas no período, inclusive quando o estoque atual é zero.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-[#f5f5f0] text-xs uppercase tracking-[0.08em] text-[#74776f]"><tr>
              <th className="px-5 py-4">Produto</th><th className="px-4 py-4">Coleção</th><th className="px-4 py-4 text-right">Saldo</th><th className="px-4 py-4 text-right">Vendidas no período</th><th className="px-4 py-4 text-right">Estoque atual</th><th className="px-4 py-4 text-right">Giro do período</th><th className="px-5 py-4 text-right">Faturamento</th>
            </tr></thead>
            <tbody className="divide-y divide-[#ecece6]">
              {data?.rows.length ? data.rows.map((row) => (
                <tr key={`${row.collection}|${row.product}`} className="hover:bg-[#fafaf7]">
                  <td className="px-5 py-4 font-medium">{row.product}</td>
                  <td className="px-4 py-4 text-[#666a62]">{row.collection === 'other' ? 'Outra / não identificada' : `Coleção ${row.collection}`}</td>
                  <td className="px-4 py-4 text-right tabular-nums">{row.sent == null ? '—' : integer.format(row.sent)}</td>
                  <td className="px-4 py-4 text-right font-semibold tabular-nums">{integer.format(row.sold)}</td>
                  <td className="px-4 py-4 text-right tabular-nums">{row.currentStock == null ? 'Sem registro de envio' : integer.format(row.currentStock)}</td>
                  <td className="px-4 py-4 text-right tabular-nums">{row.turnoverRate == null ? '—' : `${decimal.format(row.turnoverRate)}%`}</td>
                  <td className="px-5 py-4 text-right font-semibold tabular-nums">{currency.format(row.netRevenue)}</td>
                </tr>
              )) : <tr><td colSpan={7} className="px-5 py-12 text-center text-[#74776f]">{loading ? 'Carregando produtos…' : 'Nenhum produto encontrado para os filtros escolhidos.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <p className="mt-4 text-xs leading-5 text-[#777a72]">Giro do período = vendas no período ÷ (vendas no período + estoque atual), apenas para produtos com estoque conhecido. Produtos sem envio registrado permanecem no relatório de vendas, sem estimativa de estoque.</p>
    </div>
  );
}
