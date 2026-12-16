import { collection17ProductIdentity, isCollection17Product, normalizeProductName } from './collection-17';
import { getCollectionCatalog, identifyCatalogProduct, type CollectionCatalog, type CollectionFilter, type ProductCollection } from './collection-catalog';
import { displayProductName } from './tiny';
import { readPersistentCache } from './persistent-cache';
import { getTurnover, turnoverSliceVersion } from './turnover';
import type { SoldItemEvent, TurnoverStoreId } from './turnover-types';

type Store = Exclude<TurnoverStoreId, 'all'>;
type CachedSalesSlice = {
  version?: number;
  events: Array<Omit<SoldItemEvent, 'date'> & { date: string }>;
  warnings: string[];
};

export type GeneralTurnoverRow = {
  product: string;
  collection: ProductCollection;
  sent: number | null;
  sold: number;
  currentStock: number | null;
  turnoverRate: number | null;
  netRevenue: number;
};

export type GeneralTurnoverResponse = {
  rows: GeneralTurnoverRow[];
  summary: {
    products: number;
    sent: number;
    sold: number;
    currentStock: number;
    turnoverRate: number | null;
    netRevenue: number;
  };
  pendingSyncs: Array<{ store: Store; month: string }>;
  warnings: string[];
  updatedAt: string;
};

function monthRange(start: string, end: string) {
  const months: string[] = [];
  const cursor = new Date(`${start.slice(0, 7)}-01T00:00:00Z`);
  const finish = `${end.slice(0, 7)}`;
  while (cursor.toISOString().slice(0, 7) <= finish) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

function productName(catalog: CollectionCatalog, description: string) {
  const catalogProduct = identifyCatalogProduct(catalog, description);
  if (catalogProduct) return catalogProduct.product;
  const collectionProduct = collection17ProductIdentity(description);
  if (collectionProduct) return collectionProduct.product;
  const withoutSize = description.replace(/\s+(?:XGG|GG|PP|P|M|G|U|3[2468]|4[02468]|5[0246])$/i, '');
  return displayProductName(withoutSize);
}

export async function getGeneralTurnover(
  start: string,
  end: string,
  storeFilter: TurnoverStoreId,
  collectionFilter: CollectionFilter,
): Promise<GeneralTurnoverResponse> {
  const [inventory, catalog] = await Promise.all([getTurnover(storeFilter), getCollectionCatalog()]);
  const stores = (['jardins', 'escritorio', 'jk'] as const).filter(
    (store) => storeFilter === 'all' || store === storeFilter,
  );
  const requested = stores.flatMap((store) => monthRange(start, end).map((month) => ({ store, month })));
  const slices = await Promise.all(requested.map(async ({ store, month }) => ({
    store,
    month,
    cached: await readPersistentCache<CachedSalesSlice>(`turnover-events:${store}:${month}`),
  })));
  const pending = new Map<string, { store: Store; month: string }>();
  for (const slice of [...(inventory.pendingSyncs || []), ...slices.filter((slice) => slice.cached?.version !== turnoverSliceVersion(slice.store, slice.month))]) {
    pending.set(`${slice.store}|${slice.month}`, { store: slice.store, month: slice.month });
  }

  const grouped = new Map<string, GeneralTurnoverRow>();
  for (const row of inventory.rows) {
    const name = productName(catalog, row.product);
    const key = `${row.collection}|${normalizeProductName(name)}`;
    const existing = grouped.get(key) || {
      product: name,
      collection: row.collection,
      sent: null,
      sold: 0,
      currentStock: null,
      turnoverRate: null,
      netRevenue: 0,
    };
    if (row.inventoryTracked) {
      existing.sent = (existing.sent || 0) + row.sent;
      existing.currentStock = (existing.currentStock || 0) + row.currentStock;
    }
    grouped.set(key, existing);
  }

  const warnings = [...(inventory.warnings || [])];
  for (const slice of slices) {
    if (slice.cached?.version !== turnoverSliceVersion(slice.store, slice.month)) continue;
    warnings.push(...(slice.cached.warnings || []));
    for (const event of slice.cached.events) {
      const saleDate = event.date.slice(0, 10);
      if (saleDate < start || saleDate > end) continue;
      const name = productName(catalog, event.productKey);
      const catalogProduct = identifyCatalogProduct(catalog, event.productKey);
      const collection = catalogProduct?.collection || (isCollection17Product(event.productKey) ? '17' : 'other');
      const key = `${collection}|${normalizeProductName(name)}`;
      const existing = grouped.get(key) || {
        product: name,
        collection,
        sent: null,
        sold: 0,
        currentStock: null,
        turnoverRate: null,
        netRevenue: 0,
      };
      existing.sold += event.quantity;
      existing.netRevenue += Number(event.revenue) || 0;
      grouped.set(key, existing);
    }
  }

  const rows = [...grouped.values()]
    .filter((row) => row.sold > 0 || (row.currentStock ?? 0) > 0)
    // Giro Geral por Período is also restricted to the C17 catalog.
    .filter((row) => row.collection === '17')
    .map((row) => ({
      ...row,
      turnoverRate: row.currentStock == null
        ? null
        : row.currentStock + row.sold > 0
          ? (row.sold / (row.currentStock + row.sold)) * 100
          : 0,
    }))
    .sort((a, b) => b.sold - a.sold || (b.currentStock || 0) - (a.currentStock || 0) || a.product.localeCompare(b.product, 'pt-BR'));

  const sent = rows.reduce((sum, row) => sum + (row.sent || 0), 0);
  const sold = rows.reduce((sum, row) => sum + row.sold, 0);
  const currentStock = rows.reduce((sum, row) => sum + (row.currentStock || 0), 0);
  const trackedSold = rows.filter((row) => row.currentStock != null).reduce((sum, row) => sum + row.sold, 0);
  return {
    rows,
    summary: {
      products: rows.length,
      sent,
      sold,
      currentStock,
      turnoverRate: currentStock + trackedSold > 0
        ? (trackedSold / (currentStock + trackedSold)) * 100
        : null,
      netRevenue: rows.reduce((sum, row) => sum + row.netRevenue, 0),
    },
    pendingSyncs: [...pending.values()].sort((a, b) => b.month.localeCompare(a.month)),
    warnings: [...new Set(warnings)],
    updatedAt: new Date().toISOString(),
  };
}
