import { getShipments } from './shipments';
import { displayProductName, getSoldItemEventsForPeriod } from './tiny';
import { collection17ProductIdentity, normalizeProductName } from './collection-17';
import { readPersistentCache, writePersistentCache } from './persistent-cache';
import { getProductCosts, resolveProductCost } from './product-costs';
import { getJardinsV3Inventory } from './tiny-v3-inventory';
import { getTinyV3ConnectionStatus } from './tiny-v3';
import type { Shipment, SoldItemEvent, TurnoverResponse, TurnoverRow, TurnoverStoreId } from './turnover-types';

const DAY_MS = 86_400_000;
const STORE_LABELS = { jardins: 'Jardins', escritorio: 'Escritório', jk: 'JK' } as const;

function summarizeRows(rows: TurnoverRow[]) {
  const sent = rows.reduce((sum, row) => sum + row.sent, 0);
  const sold = rows.reduce((sum, row) => sum + row.sold, 0);
  const inventoryRows = rows.filter((row) => row.inventoryTracked);
  const inventorySold = inventoryRows.reduce((sum, row) => sum + row.sold, 0);
  const weightedDays = inventoryRows.reduce((sum, row) => sum + (row.averageDays || 0) * row.sold, 0);
  const netRevenue = rows.reduce((sum, row) => sum + row.netRevenue, 0);
  const missingCostRows = rows.filter((row) => row.sold > 0 && row.missingCost).length;
  const costedRows = rows.filter((row) => !row.missingCost);
  const costedRevenue = costedRows.reduce((sum, row) => sum + row.netRevenue, 0);
  const cmv = costedRows.reduce((sum, row) => sum + (row.cmv || 0), 0);
  const grossProfit = costedRevenue - cmv;
  const averageDays = inventorySold ? weightedDays / inventorySold : null;
  return {
    sent,
    sold,
    currentStock: inventoryRows.reduce((sum, row) => sum + row.currentStock, 0),
    turnoverRate: sent ? (inventorySold / sent) * 100 : 0,
    averageDays,
    netRevenue,
    cmv,
    grossProfit,
    grossMargin: costedRevenue ? (grossProfit / costedRevenue) * 100 : null,
    grossProfitPerDay: averageDays == null || grossProfit == null ? null : grossProfit / Math.max(averageDays, 1),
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

function fifoResult(shipments: Shipment[], sales: SoldItemEvent[]) {
  const lots = shipments
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map((item) => ({ date: item.date, remaining: item.quantity }));
  let sold = 0;
  let weightedDays = 0;
  const salesByDate: Record<string, number> = {};
  const weightedDaysByDate: Record<string, number> = {};
  let netRevenue = 0;
  for (const sale of sales.sort((a, b) => a.date.getTime() - b.date.getTime())) {
    let remainingSale = sale.quantity;
    for (const lot of lots) {
      if (remainingSale <= 0) break;
      if (lot.remaining <= 0 || lot.date > sale.date) continue;
      const matched = Math.min(lot.remaining, remainingSale);
      const days = Math.max(0, Math.round((sale.date.getTime() - lot.date.getTime()) / DAY_MS));
      lot.remaining -= matched;
      remainingSale -= matched;
      sold += matched;
      weightedDays += matched * days;
      netRevenue += matched * (sale.quantity ? (Number(sale.revenue) || 0) / sale.quantity : 0);
      const saleDate = dateKey(sale.date);
      salesByDate[saleDate] = (salesByDate[saleDate] || 0) + matched;
      weightedDaysByDate[saleDate] = (weightedDaysByDate[saleDate] || 0) + matched * days;
    }
  }
  return { sold, weightedDays, salesByDate, weightedDaysByDate, netRevenue };
}

type CachedSalesSlice = {
  version?: number;
  events: Array<Omit<SoldItemEvent, 'date'> & { date: string }>;
  warnings: string[];
  updatedAt: string;
};

export async function syncTurnoverSlice(store: Exclude<TurnoverStoreId, 'all'>, month: string, forceRefresh = false) {
  const key = `turnover-events:${store}:${month}`;
  if (!forceRefresh) {
    const cached = await readPersistentCache<CachedSalesSlice>(key);
    if (cached?.version === 2) return cached;
  }
  const sheet = await getShipments();
  const storeShipments = sheet.shipments.filter((item) => item.store === store);
  const dateReference = store === 'escritorio' ? sheet.shipments : storeShipments;
  const firstShipment = new Date(Math.min(...dateReference.map((item) => item.date.getTime())));
  const [year, monthNumber] = month.split('-').map(Number);
  const firstDay = monthKey(firstShipment) === month ? firstShipment.getDate() : 1;
  const lastDay = new Date(year, monthNumber, 0).getDate();
  const start = `${String(firstDay).padStart(2, '0')}/${String(monthNumber).padStart(2, '0')}/${year}`;
  const end = `${String(lastDay).padStart(2, '0')}/${String(monthNumber).padStart(2, '0')}/${year}`;
  const result = await getSoldItemEventsForPeriod(store, `${month}:${firstDay}`, start, end);
  const slice: CachedSalesSlice = {
    version: 2,
    events: result.events.map((event) => ({ ...event, date: event.date.toISOString() })),
    warnings: result.warnings,
    updatedAt: new Date().toISOString(),
  };
  await writePersistentCache(key, slice);
  return slice;
}

export async function getTurnover(storeFilter: TurnoverStoreId): Promise<TurnoverResponse> {
  if (storeFilter === 'jardins' || storeFilter === 'all') {
    const connection = await getTinyV3ConnectionStatus('jardins');
    if (!connection.connected || connection.httpStatus !== 200) {
      throw new Error('Giro de Jardins indisponível: a API Tiny V3 não confirmou HTTP 200 em /depositos. Reautorize Jardins como administrador em /api/tiny-v3/jardins/authorize.');
    }
  }
  const [sheet, costResult] = await Promise.all([
    getShipments(),
    getProductCosts().then((result) => ({ ...result, warning: '' })).catch((error) => ({
      costs: new Map<string, number>(),
      updatedAt: '',
      warning: error instanceof Error ? error.message : 'Não foi possível carregar a planilha de custos.',
    })),
  ]);
  if (!sheet.shipments.length) {
    return { summary: { sent: 0, sold: 0, currentStock: 0, turnoverRate: 0, averageDays: null, netRevenue: 0, cmv: 0, grossProfit: 0, grossMargin: null, grossProfitPerDay: null, missingCostRows: 0 }, rows: [], sheetUpdatedAt: sheet.updatedAt, updatedAt: new Date().toISOString() };
  }
  const jardinsInventory = storeFilter === 'jk' || storeFilter === 'escritorio'
    ? { shipments: [] as Shipment[], pendingSyncs: [], syncPlan: [], warnings: [] }
    : await getJardinsV3Inventory(sheet.shipments);
  const inventoryShipments = [
    ...sheet.shipments.filter((item) => item.store === 'jk'),
    ...jardinsInventory.shipments,
  ];
  const shipments = inventoryShipments.filter((item) => storeFilter === 'all' || item.store === storeFilter);
  const earliest = new Date(Math.min(...sheet.shipments.map((item) => item.date.getTime())));
  const months = monthsBetween(earliest, new Date());
  const stores = (['jardins', 'escritorio', 'jk'] as const).filter(
    (store) => storeFilter === 'all' || store === storeFilter,
  );
  const slices = await Promise.all(stores.flatMap((store) => months.map(async (month) => ({
    store,
    month,
    cached: await readPersistentCache<CachedSalesSlice>(`turnover-events:${store}:${month}`),
  }))));
  const pendingSyncs = slices
    .filter((slice) => slice.cached?.version !== 2)
    .map(({ store, month }) => ({ store, month }))
    .sort((a, b) => b.month.localeCompare(a.month));
  const events: SoldItemEvent[] = slices.flatMap((slice) => (slice.cached?.events || []).map((event) => ({
    ...event,
    date: new Date(event.date),
  })));
  const warnings = [
    ...slices.flatMap((slice) => slice.cached?.warnings || []),
    ...jardinsInventory.warnings,
    ...(costResult.warning ? [costResult.warning] : []),
  ];

  const shipmentGroups = new Map<string, { product: string; color: string; items: Shipment[] }>();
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

  const rowKeys = new Set(shipmentGroups.keys());
  for (const [key, sales] of saleGroups) {
    if (sales[0]?.store === 'escritorio') rowKeys.add(key);
  }

  const rows: TurnoverRow[] = [...rowKeys].map((key) => {
    const group = shipmentGroups.get(key);
    const sales = saleGroups.get(key) || [];
    if (!group) {
      const firstSale = sales[0];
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
        store: 'escritorio',
        storeLabel: STORE_LABELS.escritorio,
        inventoryTracked: false,
        sent: 0,
        sold,
        currentStock: 0,
        turnoverRate: 0,
        averageDays: null,
        salesByDate,
        weightedDaysByDate: {},
        netRevenue,
        cmv,
        inventoryCost: null,
        grossProfit,
        grossMargin: netRevenue && grossProfit != null ? (grossProfit / netRevenue) * 100 : null,
        grossProfitPerDay: null,
        missingCost: unitCost == null,
      } satisfies TurnoverRow;
    }
    const { items, product, color } = group;
    const sent = items.reduce((sum, item) => sum + item.quantity, 0);
    const result = fifoResult(items, sales);
    const store = items[0].store;
    const averageDays = result.sold ? result.weightedDays / result.sold : null;
    const unitCost = resolveProductCost(costResult.costs, product, color);
    const cmv = unitCost == null ? null : unitCost * result.sold;
    const currentStock = Math.max(sent - result.sold, 0);
    const inventoryCost = unitCost == null ? null : unitCost * currentStock;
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
      turnoverRate: sent ? (result.sold / sent) * 100 : 0,
      averageDays,
      salesByDate: result.salesByDate,
      weightedDaysByDate: result.weightedDaysByDate,
      netRevenue: result.netRevenue,
      cmv,
      inventoryCost,
      grossProfit,
      grossMargin: result.netRevenue && grossProfit != null ? (grossProfit / result.netRevenue) * 100 : null,
      grossProfitPerDay: averageDays == null || grossProfit == null ? null : grossProfit / Math.max(averageDays, 1),
      missingCost: unitCost == null,
    } satisfies TurnoverRow;
  }).sort((a, b) => b.turnoverRate - a.turnoverRate || b.sold - a.sold || a.product.localeCompare(b.product, 'pt-BR'));

  const response: TurnoverResponse = {
    summary: summarizeRows(rows),
    rows,
    sheetUpdatedAt: sheet.updatedAt,
    updatedAt: new Date().toISOString(),
    warnings: warnings.length ? warnings : undefined,
    pendingSyncs: pendingSyncs.length ? pendingSyncs : undefined,
    syncPlan: slices.map(({ store, month }) => ({ store, month })),
    pendingInventorySyncs: jardinsInventory.pendingSyncs.length ? jardinsInventory.pendingSyncs : undefined,
    inventorySyncPlan: jardinsInventory.syncPlan.length ? jardinsInventory.syncPlan : undefined,
  };
  return response;
}
