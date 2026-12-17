import { getStoreInventory, type StoreInventoryItem } from './store-inventory';
import { getShipments } from './shipments';
import { displayProductName, getSoldItemEventsChunk } from './tiny';
import { collection17ProductIdentity, isCollection17Product, normalizeProductName } from './collection-17';
import { getCollectionCatalog, identifyCatalogProduct, type CollectionCatalog } from './collection-catalog';
import { readPersistentCache, writePersistentCacheStrict } from './persistent-cache';
import { getProductCosts, productCostKey, resolveProductCost } from './product-costs';
import { getTinyV3TypedExitCounts } from './tiny-v3-inventory';
import type { Shipment, SoldItemEvent, TurnoverResponse, TurnoverRow, TurnoverStoreId } from './turnover-types';

const STORE_LABELS = { jardins: 'Jardins', escritorio: 'E-commerce', jk: 'JK' } as const;
const SALES_START = new Date(2026, 0, 1);
const DAY_MS = 86_400_000;

function timedSales(
  shipments: Shipment[],
  sales: SoldItemEvent[],
  unitCost: number | null | undefined,
  catalog: CollectionCatalog,
) {
  const lotsByVariant = new Map<string, Array<{ date: Date; remaining: number }>>();
  for (const shipment of shipments) {
    const key = timingProductKey(shipment.product, catalog);
    const lots = lotsByVariant.get(key) || [];
    lots.push({ date: shipment.date, remaining: shipment.quantity });
    lotsByVariant.set(key, lots);
  }
  for (const lots of lotsByVariant.values()) lots.sort((a, b) => a.date.getTime() - b.date.getTime());

  let timedSold = 0;
  let weightedDays = 0;
  let timedRevenue = 0;
  const weightedDaysByDate: Record<string, number> = {};
  for (const sale of [...sales].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    let remaining = sale.quantity;
    for (const lot of lotsByVariant.get(timingProductKey(sale.productKey, catalog)) || []) {
      if (remaining <= 0) break;
      if (lot.remaining <= 0 || lot.date > sale.date) continue;
      const matched = Math.min(remaining, lot.remaining);
      const days = Math.round((sale.date.getTime() - lot.date.getTime()) / DAY_MS);
      remaining -= matched;
      lot.remaining -= matched;
      timedSold += matched;
      weightedDays += matched * days;
      timedRevenue += matched * (sale.quantity ? sale.revenue / sale.quantity : 0);
      const day = dateKey(sale.date);
      weightedDaysByDate[day] = (weightedDaysByDate[day] || 0) + matched * days;
    }
  }
  const averageDays = timedSold ? weightedDays / timedSold : null;
  const timedGrossProfit = timedSold && unitCost != null ? timedRevenue - unitCost * timedSold : null;
  return {
    timedSold,
    averageDays,
    weightedDaysByDate,
    timedGrossProfit,
    grossProfitPerDay: averageDays == null || timedGrossProfit == null
      ? null : timedGrossProfit / Math.max(averageDays, 1),
  };
}

function summarizeRows(rows: TurnoverRow[]) {
  const sent = rows.reduce((sum, row) => sum + row.sent, 0);
  const inventorySold = rows.reduce((sum, row) => sum + row.inventorySold, 0);
  const sold = rows.reduce((sum, row) => sum + row.sold, 0);
  const inventoryRows = rows.filter((row) => row.inventoryTracked);
  const received = inventoryRows.reduce((sum, row) => sum + row.received, 0);
  const netRevenue = rows.reduce((sum, row) => sum + row.netRevenue, 0);
  const missingCostRows = rows.filter((row) => row.sold > 0 && row.missingCost).length;
  const costedRows = rows.filter((row) => !row.missingCost);
  const costedRevenue = costedRows.reduce((sum, row) => sum + row.netRevenue, 0);
  const cmv = costedRows.reduce((sum, row) => sum + (row.cmv || 0), 0);
  const grossProfit = costedRevenue - cmv;
  // The new stock sheet has no entry dates, so days in stock cannot be calculated reliably.
  const timedRows = inventoryRows.filter((row) => row.timedSold > 0 && row.averageDays != null);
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
    inventorySold,
    sold,
    currentStock: inventoryRows.reduce((sum, row) => sum + row.currentStock, 0),
    // Regra do Giro de Estoque: estoque inicial (entradas da planilha)
    // dividido pela quantidade de peças vendidas.
    turnoverRate: inventorySold > 0 ? (sent / inventorySold) * 100 : 0,
    averageDays,
    netRevenue,
    cmv,
    grossProfit,
    grossMargin: costedRevenue ? (grossProfit / costedRevenue) * 100 : null,
    grossProfitPerDay: profitAverageDays == null
      ? null : timedGrossProfit / Math.max(profitAverageDays, 1),
    missingCostRows,
  };
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function timingProductKey(description: string, catalog: CollectionCatalog) {
  const catalogMatch = identifyCatalogProduct(catalog, description);
  const identity = collection17ProductIdentity(description);
  const product = catalogMatch?.product || identity?.product || displayProductName(description);
  const color = catalogMatch?.color || identity?.color || 'Sem cor';
  return `${normalizeProductName(product)}|${normalizeProductName(color)}`;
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
  // Re-read old Dizy slices that began on the first proposal date rather than January 1.
  return store === 'escritorio' ? 4 : 2;
}

export async function syncTurnoverSlice(store: Exclude<TurnoverStoreId, 'all'>, month: string, forceRefresh = false) {
  const key = `turnover-events:${store}:${month}`;
  if (!forceRefresh) {
    const cached = await readPersistentCache<CachedSalesSlice>(key);
    if (cached?.version === turnoverSliceVersion(store, month)) return { ...cached, complete: true };
  }
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  const start = `01/${String(monthNumber).padStart(2, '0')}/${year}`;
  const end = `${String(lastDay).padStart(2, '0')}/${String(monthNumber).padStart(2, '0')}/${year}`;
  const result = await getSoldItemEventsChunk(store, month, start, end, turnoverSliceVersion(store, month));
  if (!result.complete) return { complete: false, processed: result.processed, total: result.total };
  const slice: CachedSalesSlice = {
    version: turnoverSliceVersion(store, month),
    events: result.events,
    warnings: result.warnings,
    updatedAt: new Date().toISOString(),
  };
  await writePersistentCacheStrict(key, slice);
  await writePersistentCacheStrict(`turnover-progress:${store}:${month}`, null);
  return { ...slice, complete: true, processed: result.processed, total: result.total };
}

export async function getTurnover(storeFilter: TurnoverStoreId): Promise<TurnoverResponse> {
  const stores = (['jardins', 'escritorio', 'jk'] as const).filter(
    (store) => storeFilter === 'all' || store === storeFilter,
  );
  const [inventory, costResult, datedShipmentsResult, catalog] = await Promise.all([
    stores.some((store) => store !== 'escritorio')
      ? getStoreInventory()
      : Promise.resolve({ items: [] as StoreInventoryItem[], updatedAt: '', stale: false }),
    getProductCosts().then((result) => ({ ...result, warning: '' })).catch((error) => ({
      costs: new Map<string, number>(),
      updatedAt: '',
      warning: error instanceof Error ? error.message : 'Não foi possível carregar a planilha de custos.',
    })),
    getShipments().then((result) => ({ shipments: result.shipments, warning: '' })).catch(() => ({
      shipments: [] as Shipment[],
      warning: 'As datas de envio não estão disponíveis; os indicadores de tempo não foram calculados.',
    })),
    getCollectionCatalog(),
  ]);
  const typedExitCounts = new Map<string, number>();
  const typedExitStores = new Set<'jardins' | 'jk'>();
  const typedExitWarnings: string[] = [];
  for (const store of stores.filter((value): value is 'jardins' | 'jk' => value !== 'escritorio')) {
    const productNames = inventory.items.filter((item) => item.store === store).map((item) => item.product);
    if (!productNames.length) continue;
    try {
      const counts = await getTinyV3TypedExitCounts(store, productNames);
      typedExitStores.add(store);
      for (const [key, value] of counts) typedExitCounts.set(`${store}|${key}`, value);
    } catch (error) {
      typedExitWarnings.push(`${STORE_LABELS[store]}: lançamentos V3 com Tipo não disponíveis; mantendo o valor anterior de peças vendidas.`);
    }
  }
  const shipments = inventory.items.filter((item) => storeFilter === 'all' || item.store === storeFilter);
  const slices = await Promise.all(stores.flatMap((store) => monthsBetween(SALES_START, new Date()).map(async (month) => ({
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
    ...(datedShipmentsResult.warning ? [datedShipmentsResult.warning] : []),
    ...typedExitWarnings,
  ];

  const datedShipmentsByStore = new Map<string, Shipment[]>();
  for (const shipment of datedShipmentsResult.shipments) {
    const key = `${shipment.store}|${shipment.productKey}`;
    datedShipmentsByStore.set(key, [...(datedShipmentsByStore.get(key) || []), shipment]);
    const timingKey = `${shipment.store}|base:${timingProductKey(shipment.product, catalog)}`;
    datedShipmentsByStore.set(timingKey, [...(datedShipmentsByStore.get(timingKey) || []), shipment]);
  }

  const shipmentGroups = new Map<string, { product: string; color: string; collection: TurnoverRow['collection']; ambiguous: boolean; items: StoreInventoryItem[] }>();
  const saleGroups = new Map<string, SoldItemEvent[]>();
  for (const item of shipments) {
    const catalogMatch = identifyCatalogProduct(catalog, item.product);
    const identity = collection17ProductIdentity(item.product);
    const product = catalogMatch?.product || identity?.product || displayProductName(item.product);
    const color = catalogMatch?.color || identity?.color || 'Sem cor';
    const collection = catalogMatch?.collection || (isCollection17Product(item.product) ? '17' : 'other');
    const key = `${item.store}|${normalizeProductName(product)}|${normalizeProductName(color)}`;
    const group = shipmentGroups.get(key) || { product, color, collection, ambiguous: Boolean(catalogMatch?.ambiguous), items: [] };
    group.ambiguous ||= Boolean(catalogMatch?.ambiguous);
    group.items.push(item);
    shipmentGroups.set(key, group);
  }
  for (const item of events) {
    const catalogMatch = identifyCatalogProduct(catalog, item.productKey);
    const identity = collection17ProductIdentity(item.productKey);
    const product = catalogMatch?.product || identity?.product || displayProductName(item.productKey);
    const color = catalogMatch?.color || identity?.color || 'Sem cor';
    const key = `${item.store}|${normalizeProductName(product)}|${normalizeProductName(color)}`;
    saleGroups.set(key, [...(saleGroups.get(key) || []), item]);
  }

  const rowKeys = new Set(shipmentGroups.keys());
  // Every eligible Tiny sale contributes to "Peças vendidas", even when its
  // product is absent from the stock sheet (or has no remaining stock).
  for (const key of saleGroups.keys()) rowKeys.add(key);

  const rows: TurnoverRow[] = [...rowKeys].map((key) => {
    const group = shipmentGroups.get(key);
    const sales = saleGroups.get(key) || [];
    if (!group) {
      const firstSale = sales[0];
      const catalogMatch = identifyCatalogProduct(catalog, firstSale.productKey);
      const identity = collection17ProductIdentity(firstSale.productKey);
      const product = catalogMatch?.product || identity?.product || displayProductName(firstSale.productKey);
      const color = catalogMatch?.color || identity?.color || 'Sem cor';
      const sold = sales.reduce((sum, item) => sum + item.quantity, 0);
      const netRevenue = sales.reduce((sum, item) => sum + (Number(item.revenue) || 0), 0);
      const salesByDate: Record<string, number> = {};
      for (const sale of sales) {
        const saleDate = dateKey(sale.date);
        salesByDate[saleDate] = (salesByDate[saleDate] || 0) + sale.quantity;
      }
      const unitCost = catalogMatch?.ambiguous
        ? costResult.costs.get(productCostKey(product, color))
        : resolveProductCost(costResult.costs, product, color);
      const cmv = unitCost == null ? null : unitCost * sold;
      const grossProfit = cmv == null ? null : netRevenue - cmv;
      return {
        product,
        baseProduct: product,
        color,
        collection: catalogMatch?.collection || (isCollection17Product(firstSale.productKey) ? '17' : 'other'),
        store: firstSale.store,
        storeLabel: STORE_LABELS[firstSale.store],
        inventoryTracked: false,
        sent: 0,
        inventorySold: 0,
        received: 0,
        sold,
        currentStock: 0,
        turnoverRate: 0,
        averageDays: null,
        timedSold: 0,
        timedGrossProfit: null,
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
    const { items, product, color, collection, ambiguous } = group;
    // Estoque Inicial is the accumulated inbound quantity from Controle de
    // Estoque > Lançamentos. Outbound movements are applied only to the
    // current-stock calculation below.
    const sent = items.reduce((sum, item) => sum + item.entries, 0);
    const result = salesResult(sales);
    const entries = items.reduce((sum, item) => sum + item.entries, 0);
    const exits = items.reduce((sum, item) => sum + item.exits, 0);
    const result1 = exits - result.sold;
    const received = entries - result1;
    const store = items[0].store;
    const unitCost = ambiguous
      ? costResult.costs.get(productCostKey(product, color))
      : resolveProductCost(costResult.costs, product, color);
    const cmv = unitCost == null ? null : unitCost * result.sold;
    const inventorySold = typedExitStores.has(store)
      ? typedExitCounts.get(`${store}|${productCostKey(product, color)}`) || 0
      : result.sold;
    const currentStock = entries - inventorySold;
    const inventoryCost = unitCost == null ? null : unitCost * Math.max(currentStock, 0);
    const grossProfit = cmv == null ? null : result.netRevenue - cmv;
    const datedShipments = [...new Set(items.flatMap((item) => [
      ... (datedShipmentsByStore.get(`${store}|${item.productKey}`) || []),
      ... (datedShipmentsByStore.get(`${store}|base:${timingProductKey(item.product, catalog)}`) || []),
      ... (datedShipmentsByStore.get(`all|base:${timingProductKey(item.product, catalog)}`) || []),
    ]))];
    const timing = timedSales(datedShipments, sales, unitCost, catalog);
    return {
      product,
      baseProduct: product,
      color,
      collection,
      store,
      storeLabel: STORE_LABELS[store],
      inventoryTracked: true,
      sent,
      inventorySold,
      received,
      sold: result.sold,
      currentStock,
      turnoverRate: inventorySold > 0 ? (entries / inventorySold) * 100 : 0,
      averageDays: timing.averageDays,
      timedSold: timing.timedSold,
      timedGrossProfit: timing.timedGrossProfit,
      salesByDate: result.salesByDate,
      weightedDaysByDate: timing.weightedDaysByDate,
      netRevenue: result.netRevenue,
      cmv,
      inventoryCost,
      grossProfit,
      grossMargin: result.netRevenue && grossProfit != null ? (grossProfit / result.netRevenue) * 100 : null,
      grossProfitPerDay: timing.grossProfitPerDay,
      missingCost: unitCost == null,
    } satisfies TurnoverRow;
  }).sort((a, b) => b.turnoverRate - a.turnoverRate || b.sold - a.sold || a.product.localeCompare(b.product, 'pt-BR'));

  const negativeStockRows = rows.filter((row) => row.inventoryTracked && row.currentStock < 0).length;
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
