'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Box, CalendarDays, CircleDollarSign, Layers3, PackageCheck, Palette, RefreshCw, Ruler, ShoppingBag, Store, Trophy, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InventoryTurnover } from '@/components/inventory-turnover';
import { GeneralTurnover } from '@/components/general-turnover';
import { normalizeProductName } from '@/lib/collection-17';
import type { CollectionId, SalesResponse, StoreId } from '@/lib/sales-types';
import type { TurnoverResponse } from '@/lib/turnover-types';

declare global {
  interface Document {
    modelContext?: {
      registerTool: (tool: {
        name: string;
        title: string;
        description: string;
        inputSchema: object;
        annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
        execute: (input: unknown) => Promise<unknown>;
      }, options?: { signal?: AbortSignal }) => void | Promise<void>;
    };
  }
}

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

function currentMonth() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthOptions() {
  return Array.from({ length: 24 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - index);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(date);
    return { value, label: label.charAt(0).toUpperCase() + label.slice(1) };
  });
}

function MetricCard({ eyebrow, value, detail, icon: Icon, tone = 'light', loading }: {
  eyebrow: string; value: string; detail: string; icon: typeof CircleDollarSign;
  tone?: 'dark' | 'light' | 'lime'; loading: boolean;
}) {
  const tones = {
    dark: 'bg-[#151615] text-white border-[#151615]',
    light: 'bg-white text-[#171817] border-[#deded8]',
    lime: 'bg-[#dffe68] text-[#171817] border-[#cde553]',
  };
  return (
    <article className={`relative overflow-hidden rounded-[1.35rem] border p-5 ${tones[tone]}`}>
      <div className="flex items-start justify-between gap-4">
        <p className={`text-sm font-medium ${tone === 'dark' ? 'text-white/65' : 'text-[#676a63]'}`}>{eyebrow}</p>
        <span className={`grid size-9 place-items-center rounded-full ${tone === 'dark' ? 'bg-white/10' : 'bg-black/[0.06]'}`}><Icon className="size-[1.1rem]" aria-hidden="true" /></span>
      </div>
      {loading ? <Skeleton className="mt-6 h-9 w-3/4 bg-current/10" /> : <p className="mt-5 text-[clamp(1.65rem,3vw,2.35rem)] font-semibold leading-none tracking-[-0.045em]">{value}</p>}
      <p className={`mt-3 text-xs ${tone === 'dark' ? 'text-white/55' : 'text-[#74776f]'}`}>{detail}</p>
    </article>
  );
}

function EmptyChart() {
  return (
    <div className="grid min-h-64 place-items-center rounded-2xl border border-dashed border-[#d9dad4] bg-[#fafaf7] px-6 text-center">
      <div><Box className="mx-auto size-7 text-[#8b8f85]" aria-hidden="true" /><p className="mt-3 font-medium">Nenhuma venda encontrada</p><p className="mt-1 text-sm text-[#74776f]">Experimente outro mês, loja ou coleção.</p></div>
    </div>
  );
}

export function SalesDashboard() {
  const [activeTab, setActiveTab] = useState('sales');
  const [month, setMonth] = useState(currentMonth);
  const [store, setStore] = useState<StoreId>('all');
  const [collection, setCollection] = useState<CollectionId>('all');
  const [data, setData] = useState<SalesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [appliedStore, setAppliedStore] = useState<StoreId>('all');
  const [stockByProduct, setStockByProduct] = useState<Record<string, number>>({});
  const [stockLoading, setStockLoading] = useState(false);
  const stockCache = useRef(new Map<string, Record<string, number>>());
  const salesRequestId = useRef(0);
  const appliedFilters = useRef<{ month: string; store: StoreId; collection: CollectionId } | null>(null);
  const months = useMemo(monthOptions, []);

  const loadSales = useCallback(async (filters: { month: string; store: StoreId; collection: CollectionId }, force = false) => {
    const requestId = ++salesRequestId.current;
    setLoading(true); setError(null);
    try {
      const query = new URLSearchParams(filters);
      if (force) query.set('refresh', '1');
      const response = await fetch(`/api/sales?${query}`, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(
        payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : 'Não foi possível atualizar os dados.',
      );
      if (requestId === salesRequestId.current) {
        setData(payload as SalesResponse);
        setAppliedStore(filters.store);
        appliedFilters.current = { ...filters };
      }
      if (response.headers.get('x-sales-stale') === '1') {
        const refreshQuery = new URLSearchParams(filters);
        refreshQuery.set('refresh', '1');
        refreshQuery.set('background', '1');
        void fetch(`/api/sales?${refreshQuery}`, { cache: 'no-store' })
          .then(async (fresh) => {
            if (!fresh.ok || requestId !== salesRequestId.current) return;
            const updated = await fresh.json() as SalesResponse;
            if (updated.warnings?.length) return;
            setData(updated);
          })
          .catch(() => undefined);
      }
      return payload as SalesResponse;
    } catch (caught) {
      if (requestId === salesRequestId.current) {
        setError(caught instanceof Error ? caught.message : 'Não foi possível atualizar os dados.');
        setData(null);
      }
      throw caught;
    } finally { if (requestId === salesRequestId.current) setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSales({ month: currentMonth(), store: 'all', collection: 'all' }).catch(() => undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSales]);

  // O Worker Free sincroniza os detalhes do Tiny em lotes para permanecer
  // abaixo de 50 sub-requisições. Enquanto houver progresso pendente, consulta
  // novamente sem forçar uma nova sincronização.
  useEffect(() => {
    if (!data?.syncing || !appliedFilters.current) return;
    const filters = appliedFilters.current;
    const timer = window.setTimeout(() => {
      void loadSales(filters).catch(() => undefined);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [data?.syncing, loadSales]);

  useEffect(() => {
    if (!data || activeTab !== 'sales') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (appliedStore === 'escritorio') {
        setStockByProduct({});
        setStockLoading(false);
        return;
      }
      const cached = stockCache.current.get(appliedStore);
      if (cached) {
        setStockByProduct(cached);
        setStockLoading(false);
        return;
      }
      setStockLoading(true);
      void fetch(`/api/turnover?store=${appliedStore}`, { cache: 'no-store', signal: controller.signal })
        .then(async (response) => {
          const payload = await response.json() as TurnoverResponse | { error?: string };
          if (!response.ok) throw new Error('error' in payload ? payload.error : 'Estoque indisponível');
          if ((payload as TurnoverResponse).pendingSyncs?.length) {
            setStockByProduct({});
            return;
          }
          const stock: Record<string, number> = {};
          for (const row of (payload as TurnoverResponse).rows) {
            const key = normalizeProductName(row.baseProduct || row.product);
            stock[key] = (stock[key] || 0) + row.currentStock;
          }
          stockCache.current.set(appliedStore, stock);
          setStockByProduct(stock);
        })
        .catch(() => {
          if (!controller.signal.aborted) setStockByProduct({});
        })
        .finally(() => {
          if (!controller.signal.aborted) setStockLoading(false);
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeTab, appliedStore, data]);

  useEffect(() => {
    const context = document.modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const stores: StoreId[] = ['all', 'jardins', 'escritorio', 'jk'];
    const collections: CollectionId[] = ['all', '15', '16', '17', '18'];
    void Promise.resolve(context.registerTool({
      name: 'view_sales_summary',
      title: 'Consultar resumo de vendas',
      description: 'Aplica os filtros de mês, loja e coleção no painel e retorna o resumo de vendas visível.',
      inputSchema: {
        type: 'object',
        properties: {
          month: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: 'Mês no formato AAAA-MM.' },
          store: { type: 'string', enum: stores },
          collection: { type: 'string', enum: collections },
        },
        required: ['month', 'store', 'collection'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      async execute(input) {
        const candidate = input as { month?: string; store?: StoreId; collection?: CollectionId };
        if (!candidate || !/^\d{4}-(0[1-9]|1[0-2])$/.test(candidate.month || '') || !stores.includes(candidate.store as StoreId) || !collections.includes(candidate.collection as CollectionId)) {
          throw new Error('Filtros inválidos. Use mês AAAA-MM, uma loja válida e coleção all, 15, 16, 17 ou 18.');
        }
        const next = { month: candidate.month!, store: candidate.store!, collection: candidate.collection! };
        setMonth(next.month); setStore(next.store); setCollection(next.collection);
        const result = await loadSales(next);
        return { period: result.periodLabel, collection: result.collectionLabel, ...result.summary };
      },
    }, { signal: lifecycle.signal })).catch(() => undefined);
    return () => lifecycle.abort();
  }, [loadSales]);

  const summary = data?.summary;
  const maxProductQuantity = Math.max(...(data?.products.map((product) => product.quantity) || [1]), 1);
  const maxStoreRevenue = Math.max(...(data?.stores.map((item) => item.revenue) || [1]), 1);
  const maxSellerRevenue = Math.max(...(data?.sellers.map((seller) => seller.revenue) || [1]), 1);

  return (
    <main className="min-h-screen bg-[#f4f4ef] text-[#171817]">
      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(String(value))} className="gap-0">
      <header className="border-b border-[#dcddd6] bg-[#f4f4ef]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-5 py-4 lg:px-10">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-full bg-[#151615] text-[#dffe68]"><Layers3 className="size-5" aria-hidden="true" /></span>
            <div><p className="text-lg font-semibold leading-tight tracking-[-0.03em]">Giro de Estoque</p><p className="text-xs text-[#74776f]">Visão consolidada de vendas</p></div>
          </div>
          <TabsList className="order-3 h-10 w-full justify-start overflow-x-auto bg-[#e9eae3] p-1 sm:order-none sm:w-auto" aria-label="Áreas do sistema">
            <TabsTrigger value="sales" className="shrink-0 px-4"><ShoppingBag aria-hidden="true" /> Vendas</TabsTrigger>
            <TabsTrigger value="turnover" className="shrink-0 px-4"><RefreshCw aria-hidden="true" /> Giro de Estoque</TabsTrigger>
            <TabsTrigger value="general-turnover" className="shrink-0 px-4"><CalendarDays aria-hidden="true" /> Giro Geral por Período</TabsTrigger>
          </TabsList>
          <div className="hidden items-center gap-2 rounded-full border border-[#dadbd4] bg-white px-3 py-2 text-xs text-[#62655e] sm:flex">
            <span className={`size-2 rounded-full ${error ? 'bg-[#dc5145]' : 'bg-[#83b934]'}`} />
            {error ? 'Integração indisponível' : loading ? 'Atualizando Tiny' : 'Tiny sincronizado'}
          </div>
        </div>
      </header>

      <TabsContent value="sales" className="mt-0">
      <div className="mx-auto max-w-[1480px] px-5 py-7 lg:px-10 lg:py-9">
        <section className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#777b72]">Resumo comercial</p>
            <h1 className="max-w-2xl text-[clamp(2rem,4vw,3.6rem)] font-semibold leading-[0.98] tracking-[-0.055em]">Vendas por loja,<span className="text-[#81847c]"> sem ruído.</span></h1>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1.25fr_1fr_1fr_auto] lg:min-w-[690px]">
            <label className="space-y-1.5 text-xs font-medium text-[#656860]"><span className="flex items-center gap-1.5"><CalendarDays className="size-3.5" /> Mês</span><NativeSelect className="w-full" value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Filtrar por mês">{months.map((option) => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}</NativeSelect></label>
            <label className="space-y-1.5 text-xs font-medium text-[#656860]"><span className="flex items-center gap-1.5"><Store className="size-3.5" /> Loja</span><NativeSelect className="w-full" value={store} onChange={(event) => setStore(event.target.value as StoreId)} aria-label="Filtrar por loja"><NativeSelectOption value="all">Todas as lojas</NativeSelectOption><NativeSelectOption value="jardins">Jardins</NativeSelectOption><NativeSelectOption value="escritorio">E-commerce</NativeSelectOption><NativeSelectOption value="jk">JK</NativeSelectOption></NativeSelect></label>
            <div className="space-y-1.5 text-xs font-medium text-[#656860]"><span className="flex items-center gap-1.5"><PackageCheck className="size-3.5" /> Coleção selecionada</span><div className="flex h-9 items-center rounded-md border border-[#dedfd9] bg-[#f7f8f4] px-3 text-sm text-[#252820]">Coleção 17</div></div>
            <Button className="mt-auto h-8 bg-[#171817] px-3 text-white" onClick={() => {
              const next = { month, store, collection };
              const sameFilters = appliedFilters.current?.month === month && appliedFilters.current.store === store && appliedFilters.current.collection === collection;
              void loadSales(next, sameFilters).catch(() => undefined);
            }} disabled={loading} aria-label="Atualizar vendas"><RefreshCw className={loading ? 'animate-spin' : ''} /> Aplicar filtros</Button>
          </div>
        </section>

        {error && <div role="alert" className="mt-6 flex items-start justify-between gap-4 rounded-2xl border border-[#e6b7b2] bg-[#fff3f1] px-4 py-3 text-sm text-[#8c2f28]"><p><span className="font-semibold">Não foi possível carregar as vendas.</span> {error}</p><button onClick={() => void loadSales({ month, store, collection }).catch(() => undefined)} className="shrink-0 font-semibold underline underline-offset-4">Tentar novamente</button></div>}
        {data?.warnings?.length ? <div className="mt-6 rounded-2xl border border-[#ead69a] bg-[#fff9e8] px-4 py-3 text-sm text-[#765e16]">Algumas lojas não responderam: {data.warnings.join(' • ')}</div> : null}

        <section aria-label="Indicadores principais" className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard eyebrow="Total vendido" value={currency.format(summary?.totalSold || 0)} detail={`${summary?.orders || 0} pedidos considerados`} icon={CircleDollarSign} tone="dark" loading={loading} />
          <MetricCard eyebrow="Peças vendidas" value={integer.format(summary?.piecesSold || 0)} detail="Quantidade total de itens" icon={PackageCheck} tone="lime" loading={loading} />
          <MetricCard eyebrow="Tamanho médio" value={summary?.averageSize || '—'} detail="Média ponderada por peça" icon={Ruler} loading={loading} />
          <MetricCard eyebrow="Valor médio" value={currency.format(summary?.averageTicket || 0)} detail="Valor médio por pedido" icon={ArrowUpRight} loading={loading} />
          <MetricCard eyebrow="Cor mais vendida" value={summary?.topColor || '—'} detail="Por quantidade de peças" icon={Palette} loading={loading} />
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_0.85fr]">
          <article className="rounded-[1.5rem] border border-[#deded8] bg-white p-5 sm:p-7">
            <div className="mb-7 flex items-start justify-between gap-4"><div><h2 className="text-xl font-semibold tracking-[-0.035em]">Produtos em movimento</h2><p className="mt-1 text-sm text-[#74776f]">Ranking por peças vendidas no período · estoque atual de {appliedStore === 'all' ? 'Jardins + JK' : appliedStore === 'escritorio' ? 'loja não disponível' : appliedStore === 'jardins' ? 'Jardins' : 'JK'}</p></div><span className="rounded-full bg-[#f0f1eb] px-3 py-1.5 text-xs font-medium text-[#62655e]">{data?.collectionLabel || 'Todas as coleções'}</span></div>
            {loading ? <div className="space-y-5">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-9 w-full" />)}</div> : data?.products.length ? (
              <div className="space-y-5">{data.products.map((product, index) => { const currentStock = stockByProduct[normalizeProductName(product.name)]; return <div key={product.name} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3"><span className="text-sm font-semibold tabular-nums text-[#a2a59d]">{String(index + 1).padStart(2, '0')}</span><div className="min-w-0"><div className="mb-2 flex items-baseline justify-between gap-3"><p className="truncate text-sm font-medium">{product.name}</p><p className="shrink-0 text-xs text-[#777a72]">{currency.format(product.revenue)}</p></div><div className="h-2 overflow-hidden rounded-full bg-[#eeefe9]"><div className="h-full rounded-full bg-[#171817] transition-[width] duration-500" style={{ width: `${Math.max((product.quantity / maxProductQuantity) * 100, 3)}%` }} /></div></div><div className="grid min-w-32 grid-cols-2 gap-4 text-right"><div><p className="text-base font-semibold tabular-nums">{integer.format(product.quantity)}</p><p className="text-[11px] text-[#85887f]">vendidas</p></div><div><p className="text-base font-semibold tabular-nums">{appliedStore === 'escritorio' ? '—' : stockLoading && currentStock == null ? '…' : currentStock == null ? '—' : integer.format(currentStock)}</p><p className="text-[11px] text-[#85887f]">em estoque</p></div></div></div>; })}</div>
            ) : <EmptyChart />}
          </article>

          <article className="rounded-[1.5rem] border border-[#deded8] bg-white p-5 sm:p-7">
            <div><h2 className="text-xl font-semibold tracking-[-0.035em]">Desempenho por loja</h2><p className="mt-1 text-sm text-[#74776f]">Participação no faturamento filtrado</p></div>
            {loading ? <div className="mt-8 space-y-4">{Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-24 w-full" />)}</div> : data?.stores.length ? (
              <div className="mt-8 space-y-3">{data.stores.map((item, index) => <div key={item.store} className="rounded-2xl bg-[#f5f5f0] p-4"><div className="flex items-start justify-between gap-4"><div className="flex items-center gap-3"><span className={`grid size-9 place-items-center rounded-full ${index === 0 ? 'bg-[#dffe68]' : 'bg-white'}`}><Store className="size-4" /></span><div><p className="font-semibold">{item.label}</p><p className="text-xs text-[#777a72]">{item.orders} pedidos · {integer.format(item.pieces)} peças</p></div></div><p className="text-sm font-semibold tabular-nums">{currency.format(item.revenue)}</p></div><div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[#e3e4dd]"><div className="h-full rounded-full bg-[#171817]" style={{ width: `${item.revenue ? Math.max((item.revenue / maxStoreRevenue) * 100, 3) : 0}%` }} /></div></div>)}</div>
            ) : <div className="mt-8"><EmptyChart /></div>}
            <div className="mt-6 flex items-center justify-between border-t border-[#e8e8e2] pt-5 text-xs text-[#777a72]"><span>{data?.periodLabel || 'Período selecionado'}</span><span className="flex items-center gap-1"><ArrowDownRight className="size-3.5" /> Aprovados + Faturados</span></div>
          </article>
        </section>

        <section className="mt-5 rounded-[1.5rem] border border-[#deded8] bg-white p-5 sm:p-7" aria-labelledby="seller-ranking-title">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div>
              <div className="flex items-center gap-2">
                <span className="grid size-9 place-items-center rounded-full bg-[#dffe68]"><Trophy className="size-4" aria-hidden="true" /></span>
                <h2 id="seller-ranking-title" className="text-xl font-semibold tracking-[-0.035em]">Performance dos vendedores</h2>
              </div>
              <p className="mt-2 text-sm text-[#74776f]">Peças vendidas e receita gerada dentro dos filtros aplicados</p>
            </div>
            <span className="rounded-full bg-[#f0f1eb] px-3 py-1.5 text-xs font-medium text-[#62655e]">Ordenado por receita</span>
          </div>

          {loading ? (
            <div className="mt-7 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-28 w-full rounded-2xl" />)}</div>
          ) : data?.sellers.length ? (
            <div className="mt-7 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.sellers.map((seller, index) => (
                <article key={seller.name} className={`relative overflow-hidden rounded-2xl border p-4 ${index === 0 ? 'border-[#cfe557] bg-[#f7ffd9]' : 'border-[#e3e4dd] bg-[#f8f8f4]'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${index ===0 ? 'bg-[#171817] text-[#dffe68]' : 'bg-white text-[#555950]'}`}>
                        {index === 0 ? <Trophy className="size-4" aria-hidden="true" /> : <UserRound className="size-4" aria-hidden="true" />}
                      </span>
                      <div className="min-w-0"><p className="truncate font-semibold">{seller.name}</p><p className="text-xs text-[#777a72]">{seller.orders} {seller.orders === 1 ? 'pedido' : 'pedidos'}</p></div>
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-[#a0a39a]">#{index + 1}</span>
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <div><p className="text-xs text-[#777a72]">Peças vendidas</p><p className="mt-1 text-xl font-semibold tabular-nums">{integer.format(seller.pieces)}</p></div>
                    <div className="text-right"><p className="text-xs text-[#777a72]">Total gerado</p><p className="mt-1 text-xl font-semibold tabular-nums">{currency.format(seller.revenue)}</p></div>
                  </div>
                  <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-black/[0.07]"><div className="h-full rounded-full bg-[#171817]" style={{ width: `${Math.max((seller.revenue / maxSellerRevenue) * 100, 3)}%` }} /></div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-7"><EmptyChart /></div>
          )}
        </section>

        <footer className="mt-6 flex flex-col justify-between gap-2 border-t border-[#dbdcd5] pt-5 text-xs text-[#777a72] sm:flex-row"><p>Valores calculados a partir dos itens dos pedidos aprovados e faturados.</p><p>{data ? `Atualizado em ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(data.updatedAt))}` : 'Aguardando sincronização'}</p></footer>
      </div>
      </TabsContent>
      <TabsContent value="turnover" className="mt-0"><InventoryTurnover active={activeTab === 'turnover'} /></TabsContent>
      <TabsContent value="general-turnover" className="mt-0"><GeneralTurnover active={activeTab === 'general-turnover'} /></TabsContent>
      </Tabs>
    </main>
  );
}
