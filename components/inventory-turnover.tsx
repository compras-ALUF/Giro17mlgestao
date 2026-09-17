'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  Clock3,
  DollarSign,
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
      const sold = group.reduce((sum, row) => sum + row.sold, 0);
      const currentStock = group.reduce((sum, row) => sum + row.currentStock, 0);
      const inventorySold = inventoryRows.reduce((sum, row) => sum + row.sold, 0);
      const weightedDays = inventoryRows.reduce(
        (sum, row) => sum + (row.averageDays || 0) * row.sold,
        0,
      );
      const averageDays = inventorySold ? weightedDays / inventorySold : null;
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
        sold,
        currentStock,
        turnoverRate: sent ? (inventorySold / sent) * 100 : 0,
        averageDays,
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
          averageDays == null || grossProfit == null
            ? null
            : grossProfit / Math.max(averageDays, 1),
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
  detail: string;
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
      <p
        className={`mt-3 text-xs ${tone === 'dark' ? 'text-white/55' : 'text-[#74776f]'}`}
      >
        {detail}
      </p>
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
  commercialActions,
  updateCommercialAction,
  updateCommercialEndDate,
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
  commercialActions: Record<string, CommercialAction>;
  updateCommercialAction: (key: string, action: string) => void;
  updateCommercialEndDate: (key: string, endedAt: string) => void;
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
        <span className="text-xs text-[#777a72]">
          Planilha atualizada a cada 5 minutos
        </span>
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
              <tr>
                <th className="px-6 py-4 font-semibold">Produto</th>
                <th className="px-4 py-4 font-semibold">Cor</th>
                <th className="px-4 py-4 text-center font-semibold">Entrada</th>
                <th className="px-4 py-4 font-semibold">Estoque</th>
                <th className="px-4 py-4 font-semibold">Giro</th>
                <th className="px-6 py-4 font-semibold">
                  Resultado financeiro
                </th>
              </tr>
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
                            Recebida
                          </p>
                          <p className="mt-1 font-semibold">
                            {row.inventoryTracked ? decimal.format(row.sent) : '—'}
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
                            Atual
                          </p>
                          <p className="mt-1 font-semibold">
                            {row.inventoryTracked ? decimal.format(row.currentStock) : '—'}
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
  const [search, setSearch] = useState('');
  const [data, setData] = useState<TurnoverResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [commercialActions, setCommercialActions] = useState<
    Record<string, CommercialAction>
  >({});
  const [commercialPeriod, setCommercialPeriod] = useState('all');
  const commercialMode = mode === 'commercial';

  const load = useCallback(
    async (nextStore: TurnoverStoreId, forceRefresh = false) => {
      setLoading(true);
      setError(null);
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
        const pending = forceRefresh
          ? result.syncPlan || []
          : result.pendingSyncs || [];
        for (const slice of pending) {
          const syncResponse = await fetch('/api/turnover/sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ...slice, force: forceRefresh }),
          });
          if (!syncResponse.ok) continue;
          const refreshed = await fetch(`/api/turnover?store=${nextStore}`, {
            cache: 'no-store',
          });
          if (refreshed.ok) {
            result = (await refreshed.json()) as TurnoverResponse;
            setData(result);
          }
        }
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : 'Não foi possível atualizar o giro de estoque.',
        );
      } finally {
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
          !query ||
          `${row.product} ${row.color} ${row.storeLabel}`
            .toLocaleLowerCase('pt-BR')
            .includes(query),
      ) || []
    );
  }, [data, search]);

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

  const summary = useMemo(() => {
    if (!data) return undefined;
    const sent = visibleRows.reduce((sum, row) => sum + row.sent, 0);
    const sold = visibleRows.reduce((sum, row) => {
      if (!commercialMode) return sum + row.sold;
      return (
        sum +
        (salesDuringAction(
          row,
          commercialActions[`${row.store}|${row.product}|${row.color}`],
        ) || 0)
      );
    }, 0);
    const inventorySold = visibleRows.reduce((sum, row) => {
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
    const weightedDays = visibleRows.reduce((sum, row) => {
      if (!commercialMode) return sum + (row.averageDays || 0) * row.sold;
      return (
        sum +
        weightedDaysDuringAction(
          row,
          commercialActions[`${row.store}|${row.product}|${row.color}`],
        )
      );
    }, 0);
    const netRevenue = visibleRows.reduce(
      (sum, row) => sum + row.netRevenue,
      0,
    );
    const missingCostRows = visibleRows.filter(
      (row) => row.sold > 0 && row.missingCost,
    ).length;
    const costedRows = visibleRows.filter((row) => !row.missingCost);
    const costedRevenue = costedRows.reduce(
      (sum, row) => sum + row.netRevenue,
      0,
    );
    const cmv = costedRows.reduce((sum, row) => sum + (row.cmv || 0), 0);
    const grossProfit = costedRevenue - cmv;
    const averageDays = inventorySold ? weightedDays / inventorySold : null;
    return {
      sent,
      sold,
      currentStock: visibleRows.reduce((sum, row) => sum + row.currentStock, 0),
      turnoverRate: sent ? (inventorySold / sent) * 100 : 0,
      averageDays,
      netRevenue,
      cmv,
      grossProfit,
      grossMargin:
        costedRevenue
          ? (grossProfit / costedRevenue) * 100
          : null,
      grossProfitPerDay:
        averageDays == null || grossProfit == null
          ? null
          : grossProfit / Math.max(averageDays, 1),
      missingCostRows,
    };
  }, [
    activeCommercialPeriod,
    commercialActions,
    commercialMode,
    data,
    visibleRows,
  ]);
  const tableRows = useMemo(
    () => (commercialMode ? visibleRows : groupRowsByProductAndColor(visibleRows)),
    [commercialMode, visibleRows],
  );
  const rowsWithTurnover = useMemo(
    () => tableRows.filter((row) => row.sold > 0),
    [tableRows],
  );
  const rowsWithoutTurnover = useMemo(
    () => tableRows.filter((row) => row.sold <= 0),
    [tableRows],
  );
  const searchActive = Boolean(search.trim());
  const salesOnlyStore = store === 'escritorio';
  const periodActive = commercialMode && activeCommercialPeriod !== 'all';
  const financialsPending =
    !commercialMode && Boolean(data?.pendingSyncs?.length);
  return (
    <div className="mx-auto max-w-[1480px] px-5 py-7 lg:px-10 lg:py-9">
      <section className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#777b72]">
            Estoque nas lojas
          </p>
          <h1 className="max-w-3xl text-[clamp(2rem,4vw,3.6rem)] font-semibold leading-[0.98] tracking-[-0.055em]">
            Do envio à venda,
            <span className="text-[#81847c]"> peça por peça.</span>
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-[#666a62]">
            Cruza as transferências da planilha com o Tiny para Jardins e JK.
            No Escritório, considera somente as vendas DizyCommerce aprovadas e
            faturadas. A primeira sincronização pode levar alguns minutos.
          </p>
        </div>
        <div
          className={`grid gap-3 ${commercialMode ? 'sm:grid-cols-[150px_minmax(200px,1fr)_190px_auto] lg:min-w-[820px]' : 'sm:grid-cols-[180px_minmax(220px,1fr)_auto] lg:min-w-[620px]'}`}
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
              <NativeSelectOption value="escritorio">Escritório</NativeSelectOption>
              <NativeSelectOption value="jk">JK</NativeSelectOption>
            </NativeSelect>
          </label>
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
            disabled={loading}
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
      {data?.pendingSyncs?.length ? (
        <div className="mt-6 rounded-2xl border border-[#b8d2e8] bg-[#f0f8ff] px-4 py-3 text-sm text-[#285777]">
          Atualização financeira em andamento: {data.pendingSyncs.length}{' '}
          {data.pendingSyncs.length === 1
            ? 'período restante'
            : 'períodos restantes'}
          . Os resultados concluídos já foram salvos.
        </div>
      ) : data?.warnings?.length ? (
        <div className="mt-6 rounded-2xl border border-[#ead69a] bg-[#fff9e8] px-4 py-3 text-sm text-[#765e16]">
          Atenção aos dados: {data.warnings.join(' • ')}
        </div>
      ) : null}

      <section
        className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
        aria-label="Resumo do giro de estoque"
      >
        <SummaryCard
          label="Peças enviadas"
          value={salesOnlyStore ? '—' : integer.format(summary?.sent || 0)}
          detail={
            salesOnlyStore
              ? 'Não calculado para o Escritório'
              : periodActive
              ? 'Produtos com ações neste período'
              : searchActive
                ? 'Transferências dos produtos encontrados'
                : 'Transferências para Jardins e JK'
          }
          icon={PackageCheck}
          tone="dark"
          loading={loading}
        />
        <SummaryCard
          label="Peças vendidas"
          value={integer.format(summary?.sold || 0)}
          detail={
            commercialMode
              ? periodActive
                ? 'Vendas das ações no período selecionado'
                : 'Vendas ocorridas durante as ações realizadas'
              : searchActive
                ? 'Vendas dos produtos encontrados'
                : salesOnlyStore
                  ? 'Vendas DizyCommerce aprovadas e faturadas'
                  : 'Peças enviadas que já foram vendidas'
          }
          icon={TrendingUp}
          tone="lime"
          loading={loading}
        />
        <SummaryCard
          label="Estoque atual"
          value={salesOnlyStore ? '—' : integer.format(summary?.currentStock || 0)}
          detail={
            salesOnlyStore
              ? 'Não calculado a partir de propostas comerciais'
              : periodActive
              ? 'Estoque atual dos produtos do período'
              : searchActive
                ? 'Estoque dos produtos encontrados'
                : 'Enviado menos vendido'
          }
          icon={Boxes}
          loading={loading}
        />
        <SummaryCard
          label="Taxa de giro"
          value={salesOnlyStore ? '—' : `${decimal.format(summary?.turnoverRate || 0)}%`}
          detail={
            salesOnlyStore
              ? 'Sem estoque-base para calcular o giro'
              : periodActive
              ? 'Vendas do período sobre o enviado'
              : searchActive
                ? 'Giro calculado sobre a busca'
                : 'Vendido dividido pelo enviado'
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
                : 'Do envio até a venda (FIFO)'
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
              detail="Eficiência do capital em estoque"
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
          subtitle={`${tableRows.length} combinações de produto e cor, com lojas unificadas`}
          emptyMessage="Nenhum produto encontrado."
          rows={tableRows}
          loading={loading && !data}
          commercialMode={false}
          financialsPending={financialsPending}
          commercialActions={commercialActions}
          updateCommercialAction={updateCommercialAction}
          updateCommercialEndDate={updateCommercialEndDate}
        />
      )}
      <footer className="mt-6 flex flex-col justify-between gap-2 border-t border-[#dbdcd5] pt-5 text-xs text-[#777a72] sm:flex-row">
        <p>
          Vendas são atribuídas ao lote enviado mais antigo disponível (FIFO).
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
