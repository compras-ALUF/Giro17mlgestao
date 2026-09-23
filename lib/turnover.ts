import { getShipments } from './shipments';
import { getStoreInventory, INVENTORY_START, type StoreInventoryItem } from './store-inventory';
import { displayProductName, getSoldItemEventsForPeriod } from './tiny';
import { collection17ProductIdentity, normalizeProductName } from './collection-17';
import { readPersistentCache, writePersistentCache } from './persistent-cache';
import { getProductCosts, resolveProductCost } from './product-costs';
import type { SoldItemEvent, TurnoverResponse, TurnoverRow, TurnoverStoreId } from './turnover-types';

const STORE_LABELS = { jardins: 'Jardins', escritorio: 'E-commerce', jk: 'JK' } as const;

function summarizeRows(rows: TurnoverRow[]) {
  const sent = rows.reduce((sum, row) => sum + row.sent, 0);
  const sold = rows.reduce((sum, row) => sum + row.sold, 0);
  const inventoryRows = rows.filter((row) => row.inventoryTracked);
  const inventorySold = inventoryRows.reduce((sum, row) => sum + row.sold, 0);
  const netRevenue = rows.reduce((sum, row) => sum + row.netRevenue, 0);
  const missingCostRows = rows.filter((row) => row.sold > 0 && row.missingCost).length;
  const costedRows = rows.filter((row) => !row.missingCost);
  const costedRevenue = costedRows.reduce((sum, row) => sum + row.netRevenue, 0);
  const cmv = costedRows.reduce((sum, row) => sum + (row.cmv || 0), 0);
  const grossProfit = costedRevenue - cmv;
  // The new stock sheet has no entry dates, so days in stock cannot be calculated reliably.
  const averageDays = null;
  return {
    sent,
    sold,
    currentStock: inventoryRows.reduce((sum, row) => sum + row.currentStock, 0),
    turnoverRate: sent > 0 ? (inventorySold / sent) * 100 : 0,
    averageDays,
    netRevenue,
    cmv,
    grossProfit,
    grossMargin: costedRevenue ? (grossProfit / costedRevenue) * 100 : null,
    grossProfitPerDay: null,
    missingCostRows,
  };
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthsBetween(start: Date, end: Date) {
  const months: string[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const finish = new Date(end.getFullYear(), end.getMonth(), 1);
  while (cursor <= finish) {
    months.push(monthKey(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}

function salesResult(sales: SoldItemEvent[]) {
  let sold = 0;
  const salesByDate: Record<string, number> = {};
  let netRevenue = 0;
  for (const sale of sales) {
    sold += sale.quantity;
    netRevenue += Number(sale.revenue) || 0;
    const saleDate = dateKey(sale.date);
    salesByDate[saleDate] = (salesByDate[saleDate] || 0) + sale.quantity;
  }
  return { sold, salesByDate, netRevenue };
}

type CachedSalesSlice = {
  version?: number;
  events: Array<Omit<SoldItemEvent, 'date'> & { date: string }>;
  warnings: string[];
  updatedAt: string;
};

export function turnoverSliceVersion(store: Exclude<TurnoverStoreId, 'all'>, month: string) {
  // Older July slices for Jardins/JK may start at the first proposal date rather than June 1.
  // Refresh only that month; other months already cover their full calendar range.
  if (store !== 'escritorio' && month === '2026-07') return 3;
  // Escritório includes additional Dizy order statuses.
  return store === 'escritorio' ? 3 : 2;
}

export async function syncTurnoverSlice(store: Exclude<TurnoverStoreId, 'all'>, month: string, forceRefresh = false) {
  const key = `turnover-events:${store}:${month}`;
  if (!forceRefresh) {
    const cached = await readPersistentCache<CachedSalesSlice>(key);
    if (cached?.version === turnoverSliceVersion(store, month)) return cached;
  }
  const legacy = store === 'escritorio' ? await getShipments() : null;
  const firstShipment = legacy?.shipments.length
    ? new Date(Math.min(...legacy.shipments.map((item) => item.date.getTime())))
    : INVENTORY_START;
  const [year, monthNumber] = month.split('-').map(Number);
  const firstDay = monthKey(firstShipment) === month ? firstShipment.getDate() : 1;
  const lastDay = new Date(year, monthNumber, 0).getDate();
  const start = `${String(firstDay).padStart(2, '0')}/${String(monthNumber).padStart(2, '0')}/${year}`;
  const end = `${String(lastDay).padStart(2, '0')}/${String(monthNumber).padStart(2, '0')}/${year}`;
  const result = await getSoldItemEventsForPeriod(store, `${month}:${firstDay}`, start, end);
  const slice: CachedSalesSlice = {
    version: turnoverSliceVersion(store, month),
    events: result.events.map((event) => ({ ...event, date: event.date.toISOString() })),
    warnings: result.warnings,
    updatedAt: new Date().toISOString(),
  };
  await writePersistentCache(key, slice);
  return slice;
}

export async function getTurnover(storeFilter: TurnoverStoreId): Promise<TurnoverResponse> {
  const stores = (['jardins', 'escritorio', 'jk'] as const).filter(
    (store) => storeFilter === 'all' || store === storeFilter,
  );
  const [inventory, legacy, costResult] = await Promise.all([
    stores.some((store) => store !== 'escritorio')
      ? getStoreInventory()
      : Promise.resolve({ items: [] as StoreInventoryItem[], updatedAt: '', stale: false }),
    stores.includes('escritorio') ? getShipments() : Promise.resolve(null),
    getProductCosts().then((result) => ({ ...result, warning: '' })).catch((error) => ({
      costs: new Map<string, number>(),
      updatedAt: '',
      warning: error instanceof Error ? error.message : 'Não foi possível carregar a planilha de custos.',
    })),
  ]);
  const shipments = inventory.items.filter((item) => storeFilter === 'all' || item.store === storeFilter);
  const officeStart = legacy?.shipments.length
    ? new Date(Math.min(...legacy.shipments.map((item) => item.date.getTime())))
    : INVENTORY_START;
  const slices = await Promise.all(stores.flatMap((store) => monthsBetween(store === 'escritorio' ? officeStart : INVENTORY_START, new Date()).map(async (month) => ({
    store,
    month,
    cached: await readPersistentCache<CachedSalesSlice>(`turnover-events:${store}:${month}`),
  }))));
  const pendingSyncs = slices
    .filter((slice) => slice.cached?.version !== turnoverSliceVersion(slice.store, slice.month))
    .map(({ store, month }) => ({ store, month }))
    .sort((a, b) => b.month.localeCompare(a.month));
  const events: SoldItemEvent[] = slices.flatMap((slice) => (slice.cached?.version === turnoverSliceVersion(slice.store, slice.month) ? slice.cached.events : []).map((event) => ({
    ...event,
    date: new Date(event.date),
  })));
  const warnings = [
    ...slices.flatMap((slice) => slice.cached?.version === turnoverSliceVersion(slice.store, slice.month) ? slice.cached.warnings || [] : []),
    ...(costResult.warning ? [costResult.warning] : []),
    ...(inventory.stale ? ['A planilha de estoque não respondeu; exibindo a última leitura salva.'] : []),
  ];

  const shipmentGroups = new Map<string, { product: string; color: string; items: StoreInventoryItem[] }>();
  const saleGroups = new Map<string, SoldItemEvent[]>();
  for (const item of shipments) {
    const identity = collection17ProductIdentity(item.product);
    const product = identity?.product || displayProductName(item.product);
    const color = identity?.color || 'Sem cor';
    const key = `${item.store}|${normalizeProductName(product)}|${normalizeProductName(color)}`;
    const group = shipmentGroups.get(key) || { product, color, items: [] };
    group.items.push(item);
    shipmentGroups.set(key, group);
  }
  for (const item of events) {
    const identity = collection17ProductIdentity(item.productKey);
    const product = identity?.product || displayProductName(item.productKey);
    const color = identity?.color || 'Sem cor';
    const key = `${item.store}|${normalizeProductName(product)}|${normalizeProductName(color)}`;
    saleGroups.set(key, [...(saleGroups.get(key) || []), item]);
  }

  // A sale without a matching sheet line still counts: its entry/exit base is zero.
  const rowKeys = new Set([...shipmentGroups.keys(), ...saleGroups.keys()]);
  let unmatchedSalesRows = 0;

  const rows: TurnoverRow[] = [...rowKeys].map((key) => {
    const group = shipmentGroups.get(key);
    const sales = saleGroups.get(key) || [];
    if (!group) {
      const firstSale = sales[0];
      const store = firstSale.store;
      const inventoryTracked = store !== 'escritorio';
      if (inventoryTracked) unmatchedSalesRows += 1;
      const identity = collection17ProductIdentity(firstSale.productKey);
      const product = identity?.product || displayProductName(firstSale.productKey);
      const color = identity?.color || 'Sem cor';
      const sold = sales.reduce((sum, item) => sum + item.quantity, 0);
      const netRevenue = sales.reduce((sum, item) => sum + (Number(item.revenue) || 0), 0);
      const salesByDate: Record<string, number> = {};
      for (const sale of sales) {
        const saleDate = dateKey(sale.date);
        salesByDate[saleDate] = (salesByDate[saleDate] || 0) + sale.quantity;
      }
      const unitCost = resolveProductCost(costResult.costs, product, color);
      const cmv = unitCost == null ? null : unitCost * sold;
      const grossProfit = cmv == null ? null : netRevenue - cmv;
      return {
        product,
        baseProduct: product,
        color,
        store,
        storeLabel: STORE_LABELS[store],
        inventoryTracked,
        sent: 0,
        sold,
        currentStock: inventoryTracked ? -sold : 0,
        turnoverRate: 0,
        averageDays: null,
        salesByDate,
        weightedDaysByDate: {},
        netRevenue,
        cmv,
        inventoryCost: inventoryTracked && unitCost != null ? 0 : null,
        grossProfit,
        grossMargin: netRevenue && grossProfit != null ? (grossProfit / netRevenue) * 100 : null,
        grossProfitPerDay: null,
        missingCost: unitCost == null,
      } satisfies TurnoverRow;
    }
    const { items, product, color } = group;
    const sent = items.reduce((sum, item) => sum + item.quantity, 0);
    const result = salesResult(sales);
    const store = items[0].store;
    const unitCost = resolveProductCost(costResult.costs, product, color);
    const cmv = unitCost == null ? null : unitCost * result.sold;
    const currentStock = sent - result.sold;
    const inventoryCost = unitCost == null ? null : unitCost * Math.max(currentStock, 0);
    const grossProfit = cmv == null ? null : result.netRevenue - cmv;
    return {
      product,
      baseProduct: product,
      color,
      store,
      storeLabel: STORE_LABELS[store],
      inventoryTracked: true,
      sent,
      sold: result.sold,
      currentStock,
      turnoverRate: sent > 0 ? (result.sold / sent) * 100 : 0,
      averageDays: null,
      salesByDate: result.salesByDate,
      weightedDaysByDate: {},
      netRevenue: result.netRevenue,
      cmv,
      inventoryCost,
      grossProfit,
      grossMargin: result.netRevenue && grossProfit != null ? (grossProfit / result.netRevenue) * 100 : null,
      grossProfitPerDay: null,
      missingCost: unitCost == null,
    } satisfies TurnoverRow;
  }).sort((a, b) => b.turnoverRate - a.turnoverRate || b.sold - a.sold || a.product.localeCompare(b.product, 'pt-BR'));

  const negativeStockRows = rows.filter((row) => row.inventoryTracked && row.currentStock < 0).length;
  if (unmatchedSalesRows) warnings.push(`${unmatchedSalesRows} produto(s) vendidos no Tiny não foram encontrados na planilha de Jardins/JK; a base de entrada e saída foi considerada zero.`);
  if (negativeStockRows) warnings.push(`${negativeStockRows} produto(s) ficaram com estoque negativo pela fórmula entradas − saídas − vendas; confira os lançamentos da planilha e do Tiny.`);

  const response: TurnoverResponse = {
    summary: summarizeRows(rows),
    rows,
    sheetUpdatedAt: inventory.updatedAt,
    updatedAt: new Date().toISOString(),
    warnings: warnings.length ? warnings : undefined,
    pendingSyncs: pendingSyncs.length ? pendingSyncs : undefined,
    syncPlan: slices.map(({ store, month }) => ({ store, month })),
  };
  return response;
}
