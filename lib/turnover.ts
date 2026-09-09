import { getShipments } from './shipments';
import { displayProductName, getSoldItemEvents } from './tiny';
import { readPersistentCache, writePersistentCache } from './persistent-cache';
import type { Shipment, SoldItemEvent, TurnoverResponse, TurnoverRow, TurnoverStoreId } from './turnover-types';

const DAY_MS = 86_400_000;
const STORE_LABELS = { jardins: 'Jardins', jk: 'JK' } as const;

function summarizeRows(rows: TurnoverRow[]) {
  const sent = rows.reduce((sum, row) => sum + row.sent, 0);
  const sold = rows.reduce((sum, row) => sum + row.sold, 0);
  const weightedDays = rows.reduce((sum, row) => sum + (row.averageDays || 0) * row.sold, 0);
  return {
    sent,
    sold,
    currentStock: Math.max(sent - sold, 0),
    turnoverRate: sent ? (sold / sent) * 100 : 0,
    averageDays: sold ? weightedDays / sold : null,
  };
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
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
    }
  }
  return { sold, weightedDays };
}

export async function getTurnover(storeFilter: TurnoverStoreId, forceRefresh = false): Promise<TurnoverResponse> {
  const cacheKey = `turnover:${storeFilter}`;
  if (!forceRefresh) {
    const cached = await readPersistentCache<TurnoverResponse>(cacheKey);
    if (cached) return cached;
  }
  const sheet = await getShipments();
  const shipments = sheet.shipments.filter((item) => storeFilter === 'all' || item.store === storeFilter);
  if (!shipments.length) {
    return { summary: { sent: 0, sold: 0, currentStock: 0, turnoverRate: 0, averageDays: null }, rows: [], sheetUpdatedAt: sheet.updatedAt, updatedAt: new Date().toISOString() };
  }
  const earliest = new Date(Math.min(...shipments.map((item) => item.date.getTime())));
  const months = monthsBetween(earliest, new Date());
  const salesResult = await getSoldItemEvents(months, storeFilter);

  const shipmentGroups = new Map<string, Shipment[]>();
  const saleGroups = new Map<string, SoldItemEvent[]>();
  for (const item of shipments) {
    const key = `${item.store}|${item.productKey}`;
    shipmentGroups.set(key, [...(shipmentGroups.get(key) || []), item]);
  }
  for (const item of salesResult.events) {
    const key = `${item.store}|${item.productKey}`;
    saleGroups.set(key, [...(saleGroups.get(key) || []), item]);
  }

  const rows: TurnoverRow[] = [...shipmentGroups.entries()].map(([key, items]) => {
    const sent = items.reduce((sum, item) => sum + item.quantity, 0);
    const result = fifoResult(items, saleGroups.get(key) || []);
    const store = items[0].store;
    return {
      product: items[0].product,
      baseProduct: displayProductName(items[0].product),
      store,
      storeLabel: STORE_LABELS[store],
      sent,
      sold: result.sold,
      currentStock: Math.max(sent - result.sold, 0),
      turnoverRate: sent ? (result.sold / sent) * 100 : 0,
      averageDays: result.sold ? result.weightedDays / result.sold : null,
    };
  }).sort((a, b) => b.turnoverRate - a.turnoverRate || b.sold - a.sold || a.product.localeCompare(b.product, 'pt-BR'));

  const response: TurnoverResponse = {
    summary: summarizeRows(rows),
    rows,
    sheetUpdatedAt: sheet.updatedAt,
    updatedAt: new Date().toISOString(),
    warnings: salesResult.warnings.length ? salesResult.warnings : undefined,
  };
  await writePersistentCache(cacheKey, response);
  if (storeFilter === 'all') {
    await Promise.all((['jardins', 'jk'] as const).map((store) => {
      const storeRows = rows.filter((row) => row.store === store);
      return writePersistentCache(`turnover:${store}`, { ...response, rows: storeRows, summary: summarizeRows(storeRows) });
    }));
  }
  return response;
}
