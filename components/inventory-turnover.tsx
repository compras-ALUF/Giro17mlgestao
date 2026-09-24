'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Clock3,
  DollarSign,
  Download,
  Gauge,
  PackageCheck,
  Percent,
  RefreshCw,
  Search,
  Store,
  TrendingUp,
  WalletCards,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { getProductSalePrice } from '@/lib/product-sale-prices';
import { getProductEntry } from '@/lib/product-entries';
import type {
  TurnoverResponse,
  TurnoverRow,
  TurnoverStoreId,
} from '@/lib/turnover-types';

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});
const shortDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });
const COMMERCIAL_ACTIONS = [
  'Influenciadora',
  'Instagram (feed/stories)',
  'Anúncios',
  'CRM',
  'Corrida com as vendedoras',
  'Mandar mais malinhas',
  'Provador',
  'Colocar na vitrine',
];
const COMMERCIAL_ACTIONS_STORAGE_KEY = 'aluf-commercial-product-actions';

type CommercialAction = {
  action: string;
  startedAt: string;
  endedAt: string;
};

type TurnoverColumnFilters = {
  product: string;
  color: string;
  entry: string;
  stock: string;
  turnover: string;
};

const EMPTY_TURNOVER_FILTERS: TurnoverColumnFilters = {
  product: '',
  color: '',
  entry: '',
  stock: '',
  turnover: '',
};

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function salesDuringAction(
  row: TurnoverRow,
  selectedAction?: CommercialAction,
) {
  if (!selectedAction?.startedAt || !selectedAction.endedAt) return null;
  const start = localDateKey(new Date(selectedAction.startedAt));
  return Object.entries(row.salesByDate || {}).reduce(
    (sum, [date, quantity]) =>
      date >= start && date <= selectedAction.endedAt ? sum + quantity : sum,
    0,
  );
}

function weightedDaysDuringAction(
  row: TurnoverRow,
  selectedAction?: CommercialAction,
) {
  if (!selectedAction?.startedAt || !selectedAction.endedAt) return 0;
  const start = localDateKey(new Date(selectedAction.startedAt));
  return Object.entries(row.weightedDaysByDate || {}).reduce(
    (sum, [date, weightedDays]) =>
      date >= start && date <= selectedAction.endedAt
        ? sum + weightedDays
        : sum,
    0,
  );
}

function cmvDuringAction(row: TurnoverRow, selectedAction?: CommercialAction) {
  const sold = salesDuringAction(row, selectedAction);
  if (sold == null || sold <= 0) return sold === 0 ? 0 : null;
  if (row.cmv == null || row.sold <= 0) return null;
  return (row.cmv / row.sold) * sold;
}

function commercialPeriodKey(selectedAction?: CommercialAction) {
  if (!selectedAction?.startedAt || !selectedAction.endedAt) return '';
  return `${localDateKey(new Date(selectedAction.startedAt))}|${selectedAction.endedAt}`;
}

function formatDateKey(value: string) {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

function csvText(value: string) {
  // Spreadsheet apps can evaluate imported cells as formulas.
  const safe = /^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function csvNumber(value: number | null, fractionDigits = 0) {
  return value == null || !Number.isFinite(value)
    ? ''
    : value.toFixed(fractionDigits).replace('.', ',');
}

function downloadTurnoverCsv(rows: TurnoverRow[], store: TurnoverStoreId) {
  const headers = [
    'Produto', 'Cor', 'Entrada', 'Saldo', 'Peças vendidas',
    'Recebido', 'Estoque atual', 'Taxa de giro (%)', 'Dias em estoque',
    'Faturamento líquido (R$)', 'CMV (R$)', 'Lucro bruto (R$)',
    'Margem bruta (%)',
  ];
  const lines = [
    headers.map(csvText).join(';'),
    ...rows.map((row) => [
      csvText(row.product),
      csvText(row.color),
      csvNumber(getProductEntry(row.product, row.color)),
      csvNumber(row.inventoryTracked ? row.sent : null),
      csvNumber(row.sold),
      csvNumber(row.inventoryTracked ? row.received : null),
      csvNumber(row.inventoryTracked ? row.currentStock : null),
      csvNumber(row.inventoryTracked ? row.turnoverRate : null, 1),
      csvNumber(row.averageDays, 1),
      csvNumber(row.netRevenue, 2),
      csvNumber(row.sold > 0 ? row.cmv : row.inventoryCost, 2),
      csvNumber(row.grossProfit, 2),
      csvNumber(row.grossMargin, 1),
    ].join(';')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `envios-e-giro-${store}-${localDateKey(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function groupRowsByProductAndColor(rows: TurnoverRow[]) {
  const groups = new Map<string, TurnoverRow[]>();
  for (const row of rows) {
    const key = `${row.baseProduct.trim().toLocaleUpperCase('pt-BR')}|${row.color.trim().toLocaleUpperCase('pt-BR')}`;
    groups.set(key, [...(groups.get(key) || []), row]);
  }

  return [...groups.values()]
    .map((group) => {
      const first = group[0];
      const inventoryRows = group.filter((row) => row.inventoryTracked);
      const sent = group.reduce((sum, row) => sum + row.sent, 0);
      const received = inventoryRows.reduce((sum, row) => sum + row.received, 0);
      const sold = group.reduce((sum, row) => sum + row.sold, 0);
      const currentStock = group.reduce((sum, row) => sum + row.currentStock, 0);
      const inventorySold = inventoryRows.reduce((sum, row) => sum + row.sold, 0);
      const timedRows = group.filter((row) => row.timedSold > 0 && row.averageDays != null);
      const timedSold = timedRows.reduce((sum, row) => sum + row.timedSold, 0);
      const averageDays = timedSold
        ? timedRows.reduce((sum, row) => sum + (row.averageDays || 0) * row.timedSold, 0) / timedSold
        : null;
      const profitRows = timedRows.filter((row) => row.timedGrossProfit != null);
      const timedGrossProfit = profitRows.reduce((sum, row) => sum + (row.timedGrossProfit || 0), 0);
      const profitTimedSold = profitRows.reduce((sum, row) => sum + row.timedSold, 0);
      const profitAverageDays = profitTimedSold
        ? profitRows.reduce((sum, row) => sum + (row.averageDays || 0) * row.timedSold, 0) / profitTimedSold
        : null;
      const netRevenue = group.reduce((sum, row) => sum + row.netRevenue, 0);
      const costedRows = group.filter((row) => !row.missingCost);
      const costedRevenue = costedRows.reduce((sum, row) => sum + row.netRevenue, 0);
      const hasCostedSale = costedRows.some((row) => row.sold > 0);
      const cmv = hasCostedSale
        ? costedRows.reduce((sum, row) => sum + (row.cmv || 0), 0)
        : sold > 0
          ? null
          : 0;
      const inventoryCost = group.some(
        (row) => row.currentStock > 0 && row.inventoryCost == null,
      )
        ? null
        : group.reduce((sum, row) => sum + (row.inventoryCost || 0), 0);
      const grossProfit = hasCostedSale
        ? costedRows.reduce((sum, row) => sum + (row.grossProfit || 0), 0)
        : sold > 0
          ? null
          : 0;
      const salesByDate: Record<string, number> = {};
      const weightedDaysByDate: Record<string, number> = {};
      for (const row of group) {
        for (const [date, quantity] of Object.entries(row.salesByDate || {})) {
          salesByDate[date] = (salesByDate[date] || 0) + quantity;
        }
        for (const [date, days] of Object.entries(row.weightedDaysByDate || {})) {
          weightedDaysByDate[date] = (weightedDaysByDate[date] || 0) + days;
        }
      }

      return {
        ...first,
        product: first.baseProduct,
        baseProduct: first.baseProduct,
        color: first.color,
        storeLabel: 'Lojas unificadas',
        inventoryTracked: inventoryRows.length > 0,
        sent,
        received,
        sold,
        currentStock,
        turnoverRate: received > 0 ? (inventorySold / received) * 100 : 0,
        averageDays,
        timedSold,
        timedGrossProfit: profitRows.length ? timedGrossProfit : null,
        salesByDate,
        weightedDaysByDate,
        netRevenue,
        cmv,
        inventoryCost,
        grossProfit,
        grossMargin:
          costedRevenue && grossProfit != null
            ? (grossProfit / costedRevenue) * 100
            : null,
        grossProfitPerDay:
          profitAverageDays == null
            ? null
            : timedGrossProfit / Math.max(profitAverageDays, 1),
        missingCost: group.some((row) => row.sold > 0 && row.missingCost),
      } satisfies TurnoverRow;
    })
    .sort(
      (a, b) =>
        b.turnoverRate - a.turnoverRate ||
        b.sold - a.sold ||
        a.product.localeCompare(b.product, 'pt-BR'),
    );
}

function SummaryCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = 'light',
  loading,
}: {
  label: string;
  value: string;
  detail?: string;
  icon: typeof Boxes;
  tone?: 'light' | 'dark' | 'lime';
  loading: boolean;
}) {
  const tones = {
    light: 'border-[#deded8] bg-white text-[#171817]',
    dark: 'border-[#171817] bg-[#171817] text-white',
    lime: 'border-[#cde553] bg-[#dffe68] text-[#171817]',
  };
  return (
    <article className={`rounded-[1.35rem] border p-5 ${tones[tone]}`}>
      <div className="flex items-start justify-between gap-3">
        <p
          className={`text-sm font-medium ${tone === 'dark' ? 'text-white/65' : 'text-[#676a63]'}`}
        >
          {label}
        </p>
        <span
          className={`grid size-9 place-items-center rounded-full ${tone === 'dark' ? 'bg-white/10' : 'bg-black/[0.06]'}`}
        >
          <Icon className="size-[1.1rem]" aria-hidden="true" />
        </span>
      </div>
      {loading ? (
        <Skeleton className="mt-5 h-9 w-2/3 bg-current/10" />
      ) : (
        <p className="mt-5 text-[clamp(1.65rem,3vw,2.35rem)] font-semibold leading-none tracking-[-0.045em]">
          {value}
        </p>
      )}
      {detail ? (
        <p className={`mt-3 text-xs ${tone === 'dark' ? 'text-white/55' : 'text-[#74776f]'}`}>
          {detail}
        </p>
      ) : null}
    </article>
  );
}

function InventoryRowsTable({
  id,
  title,
  subtitle,
  emptyMessage,
  rows,
  loading,
  commercialMode,
  showCommercialCmv = false,
  financialsPending,
  stockPending = false,
  commercialActions,
  updateCommercialAction,
  updateCommercialEndDate,
  columnFilters,
  productOptions = [],
  colorOptions = [],
  updateColumnFilter,
  clearColumnFilters,
  onExport,
  exportDisabled = false,
}: {
  id: string;
  title: string;
  subtitle: string;
  emptyMessage: string;
  rows: TurnoverRow[];
  loading: boolean;
  commercialMode: boolean;
  showCommercialCmv?: boolean;
  financialsPending: boolean;
  stockPending?: boolean;
  commercialActions: Record<string, CommercialAction>;
  updateCommercialAction: (key: string, action: string) => void;
  updateCommercialEndDate: (key: string, endedAt: string) => void;
  columnFilters?: TurnoverColumnFilters;
  productOptions?: string[];
  colorOptions?: string[];
  updateColumnFilter?: (key: keyof TurnoverColumnFilters, value: string) => void;
  clearColumnFilters?: () => void;
  onExport?: () => void;
  exportDisabled?: boolean;
}) {
  return (
    <section
      className="mt-5 overflow-hidden rounded-[1.5rem] border border-[#deded8] bg-white"
      aria-labelledby={id}
    >
      <div className="flex flex-col justify-between gap-2 border-b border-[#e5e6df] p-5 sm:flex-row sm:items-end sm:p-7">
        <div>
          <h2 id={id} className="text-xl font-semibold tracking-[-0.035em]">
            {title}
          </h2>
          <p className="mt-1 text-sm text-[#74776f]">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
          <span className="text-xs text-[#777a72]">
            Planilha consultada a cada 3 minutos
          </span>
          {onExport ? (
            <Button
              type="button"
              variant="outline"
              className="h-9 border-[#d7d8d1] bg-white px-3 text-xs font-semibold"
              onClick={onExport}
              disabled={exportDisabled}
              title="Baixa um arquivo CSV com os filtros aplicados para importar no Google Sheets"
            >
              <Download className="size-4" aria-hidden="true" />
              Baixar para Google Sheets (.csv)
            </Button>
          ) : null}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table
          aria-label={
            commercialMode
              ? `${title}: performance comercial por cor e loja`
              : 'Giro e rentabilidade por produto, cor e loja'
          }
          className={`w-full text-left text-sm ${commercialMode ? (showCommercialCmv ? 'min-w-[880px]' : 'min-w-[1240px]') : 'min-w-[1020px]'}`}
        >
          <thead className="bg-[#f5f5f0] text-xs uppercase tracking-[0.08em] text-[#74776f]">
            {commercialMode ? (
              showCommercialCmv ? (
                <tr>
                  <th className="w-[22%] px-5 py-4 font-semibold">Produto</th>
                  <th className="w-[10%] px-3 py-4 text-right font-semibold">
                    Estoque
                  </th>
                  <th className="w-[30%] px-3 py-4 font-semibold">
                    Ação e período
                  </th>
                  <th className="w-[16%] px-3 py-4 font-semibold">
                    Giro e venda
                  </th>
                  <th className="w-[22%] px-5 py-4 font-semibold">
                    Resultado previsto
                  </th>
                </tr>
              ) : (
                <tr>
                  <th className="px-6 py-4 font-semibold">Produto</th>
                  <th className="px-4 py-4 font-semibold">Cor</th>
                  <th className="px-4 py-4 font-semibold">Loja</th>
                  <th className="px-4 py-4 text-right font-semibold">
                    Estoque atual
                  </th>
                  <th className="min-w-64 px-4 py-4 font-semibold">Ações</th>
                  <th className="px-4 py-4 font-semibold">Data inicial</th>
                  <th className="px-4 py-4 font-semibold">Data término</th>
                  <th className="px-4 py-4 text-right font-semibold">
                    Taxa de giro
                  </th>
                  <th className="px-4 py-4 text-right font-semibold">Venda</th>
                </tr>
              )
            ) : (
              <>
                <tr>
                  <th className="px-6 pb-2 pt-4 font-semibold">Produto</th>
                  <th className="px-4 pb-2 pt-4 font-semibold">Cor</th>
                  <th className="px-4 pb-2 pt-4 text-center font-semibold">Entrada</th>
                  <th className="px-4 pb-2 pt-4 font-semibold">Estoque</th>
                  <th className="px-4 pb-2 pt-4 font-semibold">Giro</th>
                  <th className="px-6 pb-2 pt-4 font-semibold">
                    Resultado financeiro
                  </th>
                </tr>
                <tr className="border-t border-[#e5e6df] normal-case tracking-normal">
                  <th className="px-6 pb-4 pt-2">
                    <NativeSelect
                      aria-label="Filtrar por produto"
                      className="h-8 w-full bg-white text-xs"
                      value={columnFilters?.product || ''}
                      onChange={(event) => updateColumnFilter?.('product', event.target.value)}
                    >
                      <NativeSelectOption value="">Todos os produtos</NativeSelectOption>
                      {productOptions.map((product) => (
                        <NativeSelectOption key={product} value={product}>
                          {product}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </th>
                  <th className="px-4 pb-4 pt-2">
                    <NativeSelect
                      aria-label="Filtrar por cor"
                      className="h-8 w-full bg-white text-xs"
                      value={columnFilters?.color || ''}
                      onChange={(event) => updateColumnFilter?.('color', event.target.value)}
                    >
                      <NativeSelectOption value="">Todas as cores</NativeSelectOption>
                      {colorOptions.map((color) => (
                        <NativeSelectOption key={color} value={color}>
                          {color}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </th>
                  <th className="px-4 pb-4 pt-2">
                    <NativeSelect
                      aria-label="Filtrar por entrada"
                      className="h-8 w-full bg-white text-xs"
                      value={columnFilters?.entry || ''}
                      onChange={(event) => updateColumnFilter?.('entry', event.target.value)}
                    >
                      <NativeSelectOption value="">Todas</NativeSelectOption>
                      {[1, 2, 3, 4, 5].map((entry) => (
                        <NativeSelectOption key={entry} value={String(entry)}>
                          Entrada {entry}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </th>
                  <th className="px-4 pb-4 pt-2">
                    <NativeSelect
                      aria-label="Filtrar por estoque"
                      className="h-8 w-full bg-white text-xs"
                      value={columnFilters?.stock || ''}
                      onChange={(event) => updateColumnFilter?.('stock', event.target.value)}
                    >
                      <NativeSelectOption value="">Todo estoque</NativeSelectOption>
                      <NativeSelectOption value="with">Com estoque</NativeSelectOption>
                      <NativeSelectOption value="without">Sem estoque</NativeSelectOption>
                    </NativeSelect>
                  </th>
                  <th className="px-4 pb-4 pt-2">
                    <NativeSelect
                      aria-label="Filtrar por giro"
                      className="h-8 w-full bg-white text-xs"
                      value={columnFilters?.turnover || ''}
                      onChange={(event) => updateColumnFilter?.('turnover', event.target.value)}
                    >
                      <NativeSelectOption value="">Todo giro</NativeSelectOption>
                      <NativeSelectOption value="none">Sem giro</NativeSelectOption>
                      <NativeSelectOption value="up25">Até 25%</NativeSelectOption>
                      <NativeSelectOption value="25to50">De 25% a 50%</NativeSelectOption>
                      <NativeSelectOption value="50to75">De 50% a 75%</NativeSelectOption>
                      <NativeSelectOption value="75to100">De 75% a 100%</NativeSelectOption>
                      <NativeSelectOption value="100plus">100% ou mais</NativeSelectOption>
                    </NativeSelect>
                  </th>
                  <th className="px-6 pb-4 pt-2 text-right">
                    <button
                      type="button"
                      className="h-8 rounded-lg border border-[#d7d8d1] bg-white px-3 text-xs font-semibold text-[#555851] hover:bg-[#f0f1eb]"
                      onClick={clearColumnFilters}
                    >
                      Limpar filtros
                    </button>
                  </th>
                </tr>
              </>
            )}
          </thead>
          <tbody className="divide-y divide-[#ecece6]">
            {loading ? (
              Array.from({ length: 5 }).map((_, index) => (
                <tr key={index}>
                  {Array.from({
                    length: commercialMode ? (showCommercialCmv ? 5 : 9) : 6,
                  }).map((__, cell) => (
                    <td key={cell} className="px-4 py-4">
                      <Skeleton className="h-5 w-full" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length ? (
              rows.map((row) => {
                const rowKey = `${row.store}|${row.product}|${row.color}`;
                const selectedAction = commercialActions[rowKey];
                const salesInPeriod = salesDuringAction(row, selectedAction);
                const commercialCmv = cmvDuringAction(row, selectedAction);
                const displayedCommercialCmv =
                  salesInPeriod != null && salesInPeriod > 0
                    ? commercialCmv
                    : row.inventoryCost;
                const salePrice = getProductSalePrice(row.product);
                const productEntry = getProductEntry(row.product, row.color);
                const projectedRevenue =
                  row.currentStock > 0 && salePrice != null
                    ? salePrice * row.currentStock
                    : null;
                const predictedGrossProfit =
                  projectedRevenue != null && row.inventoryCost != null
                    ? projectedRevenue - row.inventoryCost
                    : null;
                const predictedGrossMargin =
                  projectedRevenue != null &&
                  projectedRevenue > 0 &&
                  predictedGrossProfit != null
                    ? (predictedGrossProfit / projectedRevenue) * 100
                    : null;
                const displayedCmv = row.sold > 0 ? row.cmv : row.inventoryCost;
                if (commercialMode && showCommercialCmv)
                  return (
                    <tr key={rowKey} className="align-top hover:bg-[#fafaf7]">
                      <td className="px-5 py-4">
                        <p
                          className={row.sold > 0 && row.missingCost ? 'font-medium text-[#b42318]' : 'font-medium'}
                          title={row.sold > 0 && row.missingCost ? 'Produto sem CMV cadastrado' : undefined}
                        >
                          {row.product}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[#74776f]">
                          <span>{row.color}</span>
                          <span aria-hidden="true">·</span>
                          <span className="rounded-full bg-[#f0f1eb] px-2 py-0.5 font-medium text-[#555851]">
                            {row.storeLabel}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-[#74776f]">
                          Valor de venda{' '}
                          <span className="font-semibold text-[#171817]">
                            {salePrice == null
                              ? 'Sem preço'
                              : currency.format(salePrice)}
                          </span>
                        </p>
                      </td>
                      <td className="px-3 py-4 text-right">
                        <p className="font-semibold tabular-nums">
                          {row.inventoryTracked ? decimal.format(row.currentStock) : '—'}
                        </p>
                        <p className="mt-1 text-xs text-[#74776f]">
                          peças atuais
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <NativeSelect
                          aria-label={`Ação comercial para ${row.product}, cor ${row.color}, na loja ${row.storeLabel}`}
                          className="w-full"
                          value={selectedAction?.action || ''}
                          onChange={(event) =>
                            updateCommercialAction(rowKey, event.target.value)
                          }
                        >
                          <NativeSelectOption value="">
                            Selecionar ação
                          </NativeSelectOption>
                          {COMMERCIAL_ACTIONS.map((action) => (
                            <NativeSelectOption key={action} value={action}>
                              {action}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <div>
                            <p className="text-[10px] uppercase text-[#8a8d85]">
                              Data inicial
                            </p>
                            <p className="mt-1 whitespace-nowrap text-xs tabular-nums">
                              {selectedAction?.startedAt
                                ? shortDate.format(
                                    new Date(selectedAction.startedAt),
                                  )
                                : '—'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase text-[#8a8d85]">
                              Data término
                            </p>
                            <Input
                              type="date"
                              aria-label={`Data de término da ação para ${row.product}, cor ${row.color}, na loja ${row.storeLabel}`}
                              className="mt-1 h-7 min-w-0 px-2 text-xs"
                              disabled={!selectedAction?.startedAt}
                              min={
                                selectedAction?.startedAt
                                  ? localDateKey(
                                      new Date(selectedAction.startedAt),
                                    )
                                  : undefined
                              }
                              value={selectedAction?.endedAt || ''}
                              onChange={(event) =>
                                updateCommercialEndDate(
                                  rowKey,
                                  event.target.value,
                                )
                              }
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-4">
                        {row.inventoryTracked ? (
                          <div className="flex items-center gap-2">
                            <progress
                              aria-label={`Taxa de giro de ${row.product}, cor ${row.color}, na loja ${row.storeLabel}`}
                              max={100}
                              value={Math.min(row.turnoverRate, 100)}
                              className="h-1.5 w-12 accent-[#171817]"
                            />
                            <span className="font-semibold tabular-nums">
                              {decimal.format(row.turnoverRate)}%
                            </span>
                          </div>
                        ) : (
                          <span className="font-semibold text-[#74776f]">—</span>
                        )}
                        <p className="mt-3 text-xs text-[#74776f]">
                          Venda{' '}
                          <span className="font-semibold text-[#171817] tabular-nums">
                            {salesInPeriod == null
                              ? '—'
                              : decimal.format(salesInPeriod)}
                          </span>
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <div className="grid grid-cols-2 gap-4 tabular-nums">
                          <div>
                            <p className="text-[10px] uppercase text-[#8a8d85]">
                              CMV
                            </p>
                            <p className="mt-1 whitespace-nowrap font-semibold">
                              {displayedCommercialCmv == null
                                ? 'Sem custo'
                                : currency.format(displayedCommercialCmv)}
                            </p>
                            {salesInPeriod == null || salesInPeriod <= 0 ? (
                              <p className="mt-0.5 text-[10px] text-[#8a8d85]">
                                Custo do estoque
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <p className="text-[10px] uppercase text-[#8a8d85]">
                              Lucro bruto previsto
                            </p>
                            <p className="mt-1 whitespace-nowrap font-semibold">
                              {row.currentStock <= 0
                                ? '—'
                                : salePrice == null
                                  ? 'Sem preço'
                                  : predictedGrossProfit == null
                                    ? 'Sem custo'
                                    : currency.format(predictedGrossProfit)}
                            </p>
                            <p className="mt-0.5 whitespace-nowrap text-[10px] text-[#8a8d85]">
                              Margem prevista{' '}
                              {row.currentStock <= 0
                                ? '—'
                                : salePrice == null
                                  ? 'Sem preço'
                                  : predictedGrossMargin == null
                                    ? 'Sem custo'
                                    : `${decimal.format(predictedGrossMargin)}%`}
                            </p>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                if (commercialMode)
                  return (
                    <tr key={rowKey} className="hover:bg-[#fafaf7]">
                      <td
                        className={row.sold > 0 && row.missingCost ? 'px-6 py-4 font-medium text-[#b42318]' : 'px-6 py-4 font-medium'}
                        title={row.sold > 0 && row.missingCost ? 'Produto sem CMV cadastrado' : undefined}
                      >
                        {row.product}
                      </td>
                      <td className="px-4 py-4">{row.color}</td>
                      <td className="px-4 py-4">
                        <span className="rounded-full bg-[#f0f1eb] px-2.5 py-1 text-xs font-medium">
                          {row.storeLabel}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right font-semibold tabular-nums">
                        {row.inventoryTracked ? decimal.format(row.currentStock) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <NativeSelect
                          aria-label={`Ação comercial para ${row.product}, cor ${row.color}, na loja ${row.storeLabel}`}
                          className="w-full min-w-60"
                          value={selectedAction?.action || ''}
                          onChange={(event) =>
                            updateCommercialAction(rowKey, event.target.value)
                          }
                        >
                          <NativeSelectOption value="">
                            Selecionar ação
                          </NativeSelectOption>
                          {COMMERCIAL_ACTIONS.map((action) => (
                            <NativeSelectOption key={action} value={action}>
                              {action}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap tabular-nums">
                        {selectedAction?.startedAt
                          ? shortDate.format(new Date(selectedAction.startedAt))
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Input
                          type="date"
                          aria-label={`Data de término da ação para ${row.product}, cor ${row.color}, na loja ${row.storeLabel}`}
                          className="min-w-36"
                          disabled={!selectedAction?.startedAt}
                          min={
                            selectedAction?.startedAt
                              ? localDateKey(new Date(selectedAction.startedAt))
                              : undefined
                          }
                          value={selectedAction?.endedAt || ''}
                          onChange={(event) =>
                            updateCommercialEndDate(rowKey, event.target.value)
                          }
                        />
                      </td>
                      <td className="px-4 py-4 text-right">
                        {row.inventoryTracked ? (
                          <div className="ml-auto flex w-28 items-center justify-end gap-2">
                            <progress
                              aria-label={`Taxa de giro de ${row.product}, cor ${row.color}, na loja ${row.storeLabel}`}
                              max={100}
                              value={Math.min(row.turnoverRate, 100)}
                              className="h-1.5 w-14 accent-[#171817]"
                            />
                            <span className="w-12 text-right font-semibold tabular-nums">
                              {decimal.format(row.turnoverRate)}%
                            </span>
                          </div>
                        ) : '—'}
                      </td>
                      <td className="px-4 py-4 text-right font-semibold tabular-nums">
                        {salesInPeriod == null
                          ? '—'
                          : decimal.format(salesInPeriod)}
                      </td>
                    </tr>
                  );
                return (
                  <tr key={rowKey} className="align-top hover:bg-[#fafaf7]">
                    <td className="px-6 py-4">
                      <p
                        className={row.sold > 0 && row.missingCost ? 'font-medium text-[#b42318]' : 'font-medium'}
                        title={row.sold > 0 && row.missingCost ? 'Produto sem CMV cadastrado' : undefined}
                      >
                        {row.product}
                      </p>
                    </td>
                    <td className="max-w-64 px-4 py-4 text-xs leading-5 text-[#666a62]">
                      {row.color}
                    </td>
                    <td className="px-4 py-4 text-center font-semibold tabular-nums">
                      {productEntry ?? '—'}
                    </td>
                    <td className="px-4 py-4">
                      <div className="grid grid-cols-3 gap-3 text-right tabular-nums">
                        <div>
                          <p className="text-[10px] uppercase text-[#8a8d85]">
                            Recebido
                          </p>
                          <p className="mt-1 font-semibold">
                            {stockPending ? '…' : row.inventoryTracked ? decimal.format(row.received) : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-[#8a8d85]">
                            Vendida
                          </p>
                          <p className="mt-1 font-semibold">
                            {decimal.format(row.sold)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-[#8a8d85]">
                            Saldo
                          </p>
                          <p className="mt-1 font-semibold">
                            {row.inventoryTracked ? decimal.format(row.sent) : '—'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {row.inventoryTracked ? (
                        <div className="flex items-center gap-2">
                          <progress
                            aria-label={`Taxa de giro de ${row.product}, cor ${row.color}, na loja ${row.storeLabel}`}
                            max={100}
                            value={Math.min(row.turnoverRate, 100)}
                            className="h-1.5 w-12 accent-[#171817]"
                          />
                          <span className="font-semibold tabular-nums">
                            {decimal.format(row.turnoverRate)}%
                          </span>
                        </div>
                      ) : (
                        <span className="font-semibold text-[#74776f]">—</span>
                      )}
                      <p className="mt-2 text-xs text-[#74776f]">
                        {row.averageDays == null
                          ? '—'
                          : `${decimal.format(row.averageDays)} dias`}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      <div className="grid grid-cols-4 gap-3 tabular-nums">
                        {financialsPending ? (
                          <p className="col-span-4 text-sm text-[#74776f]">
                            Atualizando valores financeiros…
                          </p>
                        ) : (
                          <>
                            <div>
                              <p className="text-[10px] uppercase text-[#8a8d85]">
                                Fat. líquido
                              </p>
                              <p className="mt-1 whitespace-nowrap font-semibold">
                                {currency.format(row.netRevenue)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] uppercase text-[#8a8d85]">
                                CMV
                              </p>
                              <p className="mt-1 whitespace-nowrap font-semibold">
                                {displayedCmv == null
                                  ? 'Sem custo'
                                  : currency.format(displayedCmv)}
                              </p>
                              {row.sold <= 0 && displayedCmv != null ? (
                                <p className="mt-0.5 text-[10px] text-[#8a8d85]">
                                  Custo do estoque
                                </p>
                              ) : null}
                            </div>
                            <div>
                              <p className="text-[10px] uppercase text-[#8a8d85]">
                                Lucro bruto
                              </p>
                              <p className="mt-1 whitespace-nowrap font-semibold">
                                {row.grossProfit == null
                                  ? '—'
                                  : currency.format(row.grossProfit)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] uppercase text-[#8a8d85]">
                                Margem
                              </p>
                              <p className="mt-1 whitespace-nowrap font-semibold">
                                {row.grossMargin == null
                                  ? '—'
                                  : `${decimal.format(row.grossMargin)}%`}
                              </p>
                            </div>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={commercialMode ? (showCommercialCmv ? 5 : 9) : 5}
                  className="px-6 py-14 text-center text-[#74776f]"
                >
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function InventoryTurnover({
  active,
  mode = 'turnover',
}: {
  active: boolean;
  mode?: 'turnover' | 'commercial';
}) {
  const [store, setStore] = useState<TurnoverStoreId>('all');
  const [collection, setCollection] = useState<'all' | '17'>('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<TurnoverResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [commercialActions, setCommercialActions] = useState<
    Record<string, CommercialAction>
  >({});
  const [commercialPeriod, setCommercialPeriod] = useState('all');
  const [columnFilters, setColumnFilters] = useState<TurnoverColumnFilters>(
    EMPTY_TURNOVER_FILTERS,
  );
  const commercialMode = mode === 'commercial';

  const load = useCallback(
    async (nextStore: TurnoverStoreId, forceRefresh = false) => {
      setLoading(true);
      setError(null);
      setSyncError(null);
      try {
        const response = await fetch(`/api/turnover?store=${nextStore}`, {
          cache: 'no-store',
        });
        const payload = (await response.json()) as
          | TurnoverResponse
          | { error?: string };
        if (!response.ok)
          throw new Error(
            'error' in payload && payload.error
              ? payload.error
              : 'Não foi possível atualizar o giro de estoque.',
          );
        let result = payload as TurnoverResponse;
        setData(result);
        setLoaded(true);
        // The saved snapshot is usable now; syncing older periods must not keep the dashboard in skeletons.
        setLoading(false);
        const currentMonth = new Date().toISOString().slice(0, 7);
        const pending = forceRefresh
          ? (result.syncPlan || []).filter((slice) => slice.month === currentMonth ||
              (result.pendingSyncs || []).some((missing) => missing.store === slice.store && missing.month === slice.month))
          : result.pendingSyncs || [];
        syncingRef.current = pending.length > 0;
        setSyncing(pending.length > 0);
        const failedStores = new Set<string>();
        for (const slice of pending) {
          if (failedStores.has(slice.store)) continue;
          try {
            let complete = false;
            while (!complete) {
            const syncResponse = await fetch('/api/turnover/sync', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ ...slice, force: forceRefresh }),
            });
            if (!syncResponse.ok) {
              const failure = await syncResponse.json().catch(() => ({})) as { error?: string };
              setSyncError(`${slice.store} ${slice.month}: ${failure.error || `HTTP ${syncResponse.status}`}`);
              failedStores.add(slice.store);
              break;
            }
            const progress = await syncResponse.json() as { complete: boolean; processed?: number; total?: number };
            complete = progress.complete;
            if (!complete) continue;
            const refreshed = await fetch(`/api/turnover?store=${nextStore}`, {
              cache: 'no-store',
            });
            if (refreshed.ok) {
              result = (await refreshed.json()) as TurnoverResponse;
              setData(result);
            }
            }
          } catch (caught) {
            setSyncError(`${slice.store} ${slice.month}: ${caught instanceof Error ? caught.message : 'falha de conexão'}`);
            failedStores.add(slice.store);
          }
        }
      } catch (caught) {
        // A failed automatic load must not immediately retry and hammer the Tiny API.
        setLoaded(true);
        setError(
          caught instanceof Error
            ? caught.message
            : 'Não foi possível atualizar o giro de estoque.',
        );
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!active || loaded || loading) return;
    const timer = window.setTimeout(() => void load('all'), 0);
    return () => window.clearTimeout(timer);
  }, [active, load, loaded, loading]);

  useEffect(() => {
    if (!active || !loaded || loading) return;
    let stopped = false;
    let refreshing = false;
    const timer = window.setInterval(async () => {
      if (refreshing || syncingRef.current) return;
      refreshing = true;
      try {
        const response = await fetch(`/api/turnover?store=${store}`, { cache: 'no-store' });
        if (response.ok) {
          let result = await response.json() as TurnoverResponse;
          if (!stopped) setData(result);
          const retriedStores = new Set<string>();
          for (const slice of result.pendingSyncs || []) {
            if (stopped || retriedStores.has(slice.store)) continue;
            retriedStores.add(slice.store);
            try {
              const syncResponse = await fetch('/api/turnover/sync', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(slice),
              });
              if (!syncResponse.ok) continue;
              const refreshed = await fetch(`/api/turnover?store=${store}`, { cache: 'no-store' });
              if (refreshed.ok && !stopped) {
                result = await refreshed.json() as TurnoverResponse;
                setData(result);
              }
            } catch {
              // A single failed period waits for the next three-minute retry.
            }
          }
        }
      } catch {
        // Keep the last successful view; the next interval will retry the sheet.
      } finally {
        refreshing = false;
      }
    }, 3 * 60_000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [active, loaded, loading, store]);

  useEffect(() => {
    if (!commercialMode) return;
    try {
      const saved = window.localStorage.getItem(COMMERCIAL_ACTIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<
          string,
          string | CommercialAction
        >;
        const migrated = Object.fromEntries(
          Object.entries(parsed).map(([key, value]) => [
            key,
            typeof value === 'string'
              ? { action: value, startedAt: '', endedAt: '' }
              : { ...value, endedAt: value.endedAt || '' },
          ]),
        );
        setCommercialActions(migrated);
      }
    } catch {
      setCommercialActions({});
    }
  }, [commercialMode]);

  const updateCommercialAction = useCallback((key: string, action: string) => {
    setCommercialActions((current) => {
      const next = { ...current };
      if (action)
        next[key] = {
          action,
          startedAt: new Date().toISOString(),
          endedAt: '',
        };
      else delete next[key];
      try {
        window.localStorage.setItem(
          COMMERCIAL_ACTIONS_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // A seleção continua disponível durante a sessão se o navegador bloquear o armazenamento.
      }
      return next;
    });
  }, []);

  const updateCommercialEndDate = useCallback(
    (key: string, endedAt: string) => {
      setCommercialActions((current) => {
        if (!current[key]) return current;
        const next = { ...current, [key]: { ...current[key], endedAt } };
        try {
          window.localStorage.setItem(
            COMMERCIAL_ACTIONS_STORAGE_KEY,
            JSON.stringify(next),
          );
        } catch {
          // A data continua disponível durante a sessão se o navegador bloquear o armazenamento.
        }
        return next;
      });
    },
    [],
  );

  const filteredRows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR');
    return (
      data?.rows.filter(
        (row) =>
          (store === 'all' || row.store === store) &&
          (commercialMode || collection === 'all' || row.collection === collection) &&
          (!query ||
            `${row.product} ${row.color} ${row.storeLabel}`
              .toLocaleLowerCase('pt-BR')
              .includes(query)),
      ) || []
    );
  }, [collection, commercialMode, data, search, store]);

  const commercialPeriods = useMemo(() => {
    const periods = new Map<string, { start: string; end: string }>();
    Object.values(commercialActions).forEach((selectedAction) => {
      const key = commercialPeriodKey(selectedAction);
      if (!key) return;
      const [start, end] = key.split('|');
      periods.set(key, { start, end });
    });
    return [...periods.entries()]
      .map(([key, dates]) => ({
        key,
        label: `${formatDateKey(dates.start)} a ${formatDateKey(dates.end)}`,
      }))
      .sort((a, b) => b.key.localeCompare(a.key));
  }, [commercialActions]);

  const activeCommercialPeriod = commercialPeriods.some(
    (period) => period.key === commercialPeriod,
  )
    ? commercialPeriod
    : 'all';
  const visibleRows = useMemo(() => {
    if (!commercialMode || activeCommercialPeriod === 'all')
      return filteredRows;
    return filteredRows.filter(
      (row) =>
        commercialPeriodKey(
          commercialActions[`${row.store}|${row.product}|${row.color}`],
        ) === activeCommercialPeriod,
    );
  }, [activeCommercialPeriod, commercialActions, commercialMode, filteredRows]);

  const tableRows = useMemo(
    () => (commercialMode ? visibleRows : groupRowsByProductAndColor(visibleRows)),
    [commercialMode, visibleRows],
  );
  const turnoverColorOptions = useMemo(
    () =>
      [...new Set(tableRows.map((row) => row.color))].sort((a, b) =>
        a.localeCompare(b, 'pt-BR'),
      ),
    [tableRows],
  );
  const turnoverProductOptions = useMemo(
    () =>
      [...new Set(tableRows.map((row) => row.product))].sort((a, b) =>
        a.localeCompare(b, 'pt-BR'),
      ),
    [tableRows],
  );
  const filteredTurnoverRows = useMemo(() => {
    if (commercialMode) return tableRows;
    return tableRows.filter((row) => {
      const entry = getProductEntry(row.product, row.color);
      const matchesProduct =
        !columnFilters.product || row.product === columnFilters.product;
      const matchesColor = !columnFilters.color || row.color === columnFilters.color;
      const matchesEntry =
        !columnFilters.entry || String(entry ?? '') === columnFilters.entry;
      const matchesStock =
        !columnFilters.stock ||
        (columnFilters.stock === 'with'
          ? row.currentStock > 0
          : row.currentStock <= 0);
      const matchesTurnover =
        !columnFilters.turnover ||
        (columnFilters.turnover === 'none'
          ? row.turnoverRate <= 0
          : columnFilters.turnover === 'up25'
            ? row.turnoverRate > 0 && row.turnoverRate <= 25
            : columnFilters.turnover === '25to50'
              ? row.turnoverRate > 25 && row.turnoverRate <= 50
              : columnFilters.turnover === '50to75'
                ? row.turnoverRate > 50 && row.turnoverRate <= 75
                : columnFilters.turnover === '75to100'
                  ? row.turnoverRate > 75 && row.turnoverRate < 100
                  : row.turnoverRate >= 100);
      return (
        matchesProduct &&
        matchesColor &&
        matchesEntry &&
        matchesStock &&
        matchesTurnover
      );
    });
  }, [columnFilters, commercialMode, tableRows]);
  const summaryRows = commercialMode ? visibleRows : filteredTurnoverRows;

  const summary = useMemo(() => {
    if (!data) return undefined;
    const sent = summaryRows.reduce((sum, row) => sum + row.sent, 0);
    const sold = summaryRows.reduce((sum, row) => {
      if (!commercialMode) return sum + row.sold;
      return (
        sum +
        (salesDuringAction(
          row,
          commercialActions[`${row.store}|${row.product}|${row.color}`],
        ) || 0)
      );
    }, 0);
    const inventorySold = summaryRows.reduce((sum, row) => {
      if (!row.inventoryTracked) return sum;
      if (!commercialMode) return sum + row.sold;
      return (
        sum +
        (salesDuringAction(
          row,
          commercialActions[`${row.store}|${row.product}|${row.color}`],
        ) || 0)
      );
    }, 0);
    const received = summaryRows.reduce(
      (sum, row) => sum + (row.inventoryTracked ? row.received : 0),
      0,
    );
    const netRevenue = summaryRows.reduce(
      (sum, row) => sum + row.netRevenue,
      0,
    );
    const missingCostRows = summaryRows.filter(
      (row) => row.sold > 0 && row.missingCost,
    ).length;
    const costedRows = summaryRows.filter((row) => !row.missingCost);
    const costedRevenue = costedRows.reduce(
      (sum, row) => sum + row.netRevenue,
      0,
    );
    const cmv = costedRows.reduce((sum, row) => sum + (row.cmv || 0), 0);
    const grossProfit = costedRevenue - cmv;
    const timedRows = summaryRows.filter((row) => row.inventoryTracked && row.timedSold > 0 && row.averageDays != null);
    const timedSold = timedRows.reduce((sum, row) => sum + row.timedSold, 0);
    const averageDays = timedSold
      ? timedRows.reduce((sum, row) => sum + (row.averageDays || 0) * row.timedSold, 0) / timedSold
      : null;
    const profitRows = timedRows.filter((row) => row.timedGrossProfit != null);
    const timedGrossProfit = profitRows.reduce((sum, row) => sum + (row.timedGrossProfit || 0), 0);
    const profitTimedSold = profitRows.reduce((sum, row) => sum + row.timedSold, 0);
    const profitAverageDays = profitTimedSold
      ? profitRows.reduce((sum, row) => sum + (row.averageDays || 0) * row.timedSold, 0) / profitTimedSold
      : null;
    return {
      sent,
      sold,
      currentStock: summaryRows.reduce((sum, row) => sum + row.currentStock, 0),
      turnoverRate: received > 0 ? (inventorySold / received) * 100 : 0,
      averageDays,
      netRevenue,
      cmv,
      grossProfit,
      grossMargin:
        costedRevenue
          ? (grossProfit / costedRevenue) * 100
          : null,
      grossProfitPerDay:
        profitAverageDays == null
          ? null
          : timedGrossProfit / Math.max(profitAverageDays, 1),
      missingCostRows,
    };
  }, [
    activeCommercialPeriod,
    commercialActions,
    commercialMode,
    data,
    summaryRows,
  ]);
  const rowsWithTurnover = useMemo(
    () => filteredTurnoverRows.filter((row) => row.sold > 0),
    [filteredTurnoverRows],
  );
  const rowsWithoutTurnover = useMemo(
    () => filteredTurnoverRows.filter((row) => row.sold <= 0),
    [filteredTurnoverRows],
  );
  const columnFiltersActive = Object.values(columnFilters).some(Boolean);
  const searchActive = Boolean(search.trim()) || columnFiltersActive || (!commercialMode && collection !== 'all');
  const salesOnlyStore = store === 'escritorio';
  const periodActive = commercialMode && activeCommercialPeriod !== 'all';
  // Saved months remain visible, explicitly marked as partial until backfill finishes.
  const financialsPending = false;
  const stockPending = false;
  return (
    <div className="mx-auto max-w-[1480px] px-5 py-7 lg:px-10 lg:py-9">
      <section className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#777b72]">
            Estoque nas lojas
          </p>
          <h1 className="max-w-3xl text-[clamp(2rem,4vw,3.6rem)] font-semibold leading-[0.98] tracking-[-0.055em]">
            Das entradas à venda,
            <span className="text-[#81847c]"> peça por peça.</span>
          </h1>
        </div>
        <div
          className={`grid gap-3 ${commercialMode ? 'sm:grid-cols-[150px_minmax(200px,1fr)_190px_auto] lg:min-w-[820px]' : 'sm:grid-cols-[150px_180px_minmax(220px,1fr)_auto] lg:min-w-[820px]'}`}
        >
          <label
            htmlFor="turnover-store"
            className="space-y-1.5 text-xs font-medium text-[#656860]"
          >
            <span className="flex items-center gap-1.5">
              <Store className="size-3.5" /> Loja
            </span>
            <NativeSelect
              id="turnover-store"
              className="w-full"
              value={store}
              onChange={(event) =>
                setStore(event.target.value as TurnoverStoreId)
              }
            >
              <NativeSelectOption value="all">Todas as lojas</NativeSelectOption>
              <NativeSelectOption value="jardins">Jardins</NativeSelectOption>
              <NativeSelectOption value="escritorio">E-commerce</NativeSelectOption>
              <NativeSelectOption value="jk">JK</NativeSelectOption>
            </NativeSelect>
          </label>
          {!commercialMode ? (
            <label htmlFor="turnover-collection" className="space-y-1.5 text-xs font-medium text-[#656860]">
              <span className="flex items-center gap-1.5"><PackageCheck className="size-3.5" /> Coleção</span>
              <NativeSelect id="turnover-collection" className="w-full" value={collection} onChange={(event) => setCollection(event.target.value as 'all' | '17')}>
                <NativeSelectOption value="all">Geral</NativeSelectOption>
                <NativeSelectOption value="17">Coleção 17</NativeSelectOption>
              </NativeSelect>
            </label>
          ) : null}
          <label
            htmlFor="turnover-search"
            className="space-y-1.5 text-xs font-medium text-[#656860]"
          >
            <span className="flex items-center gap-1.5">
              <Search className="size-3.5" /> Produto
            </span>
            <Input
              id="turnover-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar produto ou cor"
            />
          </label>
          {commercialMode ? (
            <label
              htmlFor="commercial-period"
              className="space-y-1.5 text-xs font-medium text-[#656860]"
            >
              <span>Período</span>
              <NativeSelect
                id="commercial-period"
                className="w-full"
                value={activeCommercialPeriod}
                onChange={(event) => setCommercialPeriod(event.target.value)}
              >
                <NativeSelectOption value="all">
                  Todos os períodos
                </NativeSelectOption>
                {commercialPeriods.map((period) => (
                  <NativeSelectOption key={period.key} value={period.key}>
                    {period.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          ) : null}
          <Button
            className="mt-auto h-8 bg-[#171817] px-3 text-white"
            onClick={() => void load(store, true)}
            disabled={loading || syncing}
          >
            <RefreshCw className={loading ? 'animate-spin' : ''} /> Atualizar
          </Button>
        </div>
      </section>

      {error ? (
        <div
          role="alert"
          className="mt-6 rounded-2xl border border-[#e6b7b2] bg-[#fff3f1] px-4 py-3 text-sm text-[#8c2f28]"
        >
          <span className="font-semibold">
            Não foi possível calcular o giro.
          </span>{' '}
          {error}
        </div>
      ) : null}
      {data?.warnings?.length ? (
        <div className="mt-6 rounded-2xl border border-[#ead69a] bg-[#fff9e8] px-4 py-3 text-sm text-[#765e16]">
          Atenção aos dados: {data.warnings.join(' • ')}
        </div>
      ) : null}
      {data?.pendingSyncs?.length ? (
        <span className="mt-3 inline-block rounded-full border border-[#b8d2e8] bg-[#f0f8ff] px-3 py-1 text-xs text-[#285777]" title="As vendas ainda estão sendo sincronizadas; os totais podem mudar.">
          Dados parciais
        </span>
      ) : null}
      {syncError ? (
        <div role="alert" className="mt-3 rounded-2xl border border-[#e6b7b2] bg-[#fff3f1] px-4 py-3 text-sm text-[#8c2f28]">
          A atualização foi interrompida em {syncError}. O progresso salvo será retomado na próxima tentativa.
        </div>
      ) : null}

      <section
        className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
        aria-label="Resumo do giro de estoque"
      >
        <SummaryCard
          label="Saldo"
          value={salesOnlyStore ? '—' : integer.format(summary?.sent || 0)}
          icon={PackageCheck}
          tone="dark"
          loading={loading}
        />
        <SummaryCard
          label="Peças vendidas"
          value={stockPending ? '…' : integer.format(summary?.sold || 0)}
          icon={TrendingUp}
          tone="lime"
          loading={loading}
        />
        <SummaryCard
          label="Estoque atual"
          value={salesOnlyStore ? '—' : stockPending ? '…' : integer.format(summary?.currentStock || 0)}
          icon={Boxes}
          loading={loading}
        />
        <SummaryCard
          label="Taxa de giro"
          value={salesOnlyStore ? '—' : stockPending ? '…' : `${decimal.format(summary?.turnoverRate || 0)}%`}
          detail={
            salesOnlyStore
              ? 'Sem estoque-base para calcular o giro'
              : periodActive
              ? 'Vendas do período divididas pelo recebido'
              : searchActive
                ? 'Giro calculado sobre a busca'
                : 'Vendido dividido pelo recebido'
          }
          icon={RefreshCw}
          loading={loading}
        />
        <SummaryCard
          label="Tempo médio"
          value={
            salesOnlyStore || summary?.averageDays == null
              ? '—'
              : `${decimal.format(summary.averageDays)} dias`
          }
          detail={
            salesOnlyStore
              ? 'Sem data de envio para calcular o prazo'
              : periodActive
              ? 'Tempo médio das vendas do período'
              : searchActive
                ? 'Tempo médio dos produtos encontrados'
                : 'Da data de envio à venda, nas peças com datas identificadas'
          }
          icon={Clock3}
          loading={loading}
        />
        {!commercialMode ? (
          <>
            <SummaryCard
              label="Faturamento líquido"
              value={
                financialsPending
                  ? 'Atualizando…'
                  : currency.format(summary?.netRevenue || 0)
              }
              detail={
                financialsPending
                  ? `${data?.pendingSyncs?.length} períodos aguardando preços do Tiny`
                  : 'Valor das peças vendidas no Tiny'
              }
              icon={WalletCards}
              loading={loading}
            />
            <SummaryCard
              label="CMV"
              value={
                financialsPending
                  ? 'Atualizando…'
                  : summary?.cmv == null
                    ? '—'
                    : currency.format(summary.cmv)
              }
              detail={
                financialsPending
                  ? 'Será exibido após concluir a atualização'
                  : 'Custo das mercadorias vendidas'
              }
              icon={DollarSign}
              loading={loading}
            />
            <SummaryCard
              label="Lucro bruto"
              value={
                financialsPending
                  ? 'Atualizando…'
                  : summary?.grossProfit == null
                    ? '—'
                    : currency.format(summary.grossProfit)
              }
              detail="Faturamento líquido menos CMV"
              icon={TrendingUp}
              tone="lime"
              loading={loading}
            />
            <SummaryCard
              label="Margem bruta"
              value={
                financialsPending
                  ? 'Atualizando…'
                  : summary?.grossMargin == null
                    ? '—'
                    : `${decimal.format(summary.grossMargin)}%`
              }
              detail="Lucro bruto sobre o faturamento"
              icon={Percent}
              loading={loading}
            />
            <SummaryCard
              label="Lucro bruto/dia"
              value={
                financialsPending
                  ? 'Atualizando…'
                  : summary?.grossProfitPerDay == null
                    ? '—'
                    : currency.format(summary.grossProfitPerDay)
              }
              detail="Lucro das peças com data de envio dividido pelo tempo médio"
              icon={Gauge}
              tone="dark"
              loading={loading}
            />
          </>
        ) : null}
      </section>

      {commercialMode ? (
        <>
          <InventoryRowsTable
            id="products-with-turnover"
            title="Produtos com giro"
            subtitle={`${rowsWithTurnover.length} combinações com vendas`}
            emptyMessage="Nenhum produto com giro encontrado."
            rows={rowsWithTurnover}
            loading={loading && !data}
            commercialMode
            showCommercialCmv
            financialsPending={false}
            commercialActions={commercialActions}
            updateCommercialAction={updateCommercialAction}
            updateCommercialEndDate={updateCommercialEndDate}
          />
          <InventoryRowsTable
            id="products-without-turnover"
            title="Produtos sem giro"
            subtitle={`${rowsWithoutTurnover.length} combinações sem vendas`}
            emptyMessage="Nenhum produto sem giro encontrado."
            rows={rowsWithoutTurnover}
            loading={loading && !data}
            commercialMode
            financialsPending={false}
            commercialActions={commercialActions}
            updateCommercialAction={updateCommercialAction}
            updateCommercialEndDate={updateCommercialEndDate}
          />
        </>
      ) : (
        <InventoryRowsTable
          id="turnover-table-title"
          title="Lista de envios e giro"
          subtitle={`${filteredTurnoverRows.length}${columnFiltersActive ? ` de ${tableRows.length}` : ''} combinações de produto e cor, com lojas unificadas`}
          emptyMessage="Nenhum produto encontrado."
          rows={filteredTurnoverRows}
          loading={loading && !data}
          commercialMode={false}
          financialsPending={financialsPending}
          stockPending={stockPending}
          commercialActions={commercialActions}
          updateCommercialAction={updateCommercialAction}
          updateCommercialEndDate={updateCommercialEndDate}
          columnFilters={columnFilters}
          productOptions={turnoverProductOptions}
          colorOptions={turnoverColorOptions}
          updateColumnFilter={(key, value) =>
            setColumnFilters((current) => ({ ...current, [key]: value }))
          }
          clearColumnFilters={() => setColumnFilters(EMPTY_TURNOVER_FILTERS)}
          onExport={() => downloadTurnoverCsv(filteredTurnoverRows, store)}
          exportDisabled={!data || loading || financialsPending || filteredTurnoverRows.length === 0}
        />
      )}
      <footer className="mt-6 flex flex-col justify-between gap-2 border-t border-[#dbdcd5] pt-5 text-xs text-[#777a72] sm:flex-row">
        <p>
          Recebido = entradas − (saídas da planilha − vendas do Tiny). Estoque atual = entradas − saídas da planilha − vendas do Tiny desde 01/01/2026. O tempo considera somente vendas vinculadas a envios com data identificada.
        </p>
        <p>
          {data
            ? `Atualizado em ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(data.updatedAt))}`
            : 'Aguardando sincronização'}
        </p>
      </footer>
    </div>
  );
}
