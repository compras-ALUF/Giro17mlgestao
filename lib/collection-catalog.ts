import { normalizeProductName } from './collection-17';
import { COLLECTION_SNAPSHOT } from './collection-catalog-snapshot';
import { parseCsv } from './shipments';

export type ProductCollection = '15' | '16' | '17' | '18' | 'other';
export type CollectionFilter = 'all' | ProductCollection;

type CatalogEntry = {
  collection: Exclude<ProductCollection, 'other'>;
  product: string;
  color: string;
  cost: number | null;
  productKey: string;
  colorKey: string;
};

export type CollectionCatalog = {
  entriesByProduct: Map<string, CatalogEntry[]>;
  productKeys: string[];
  unambiguousCosts: Map<string, number>;
  updatedAt: string;
  stale: boolean;
};

const SHEET_ID = '1dq2T-YeHtSAClJX9G8TTWK3TkFD_eZxPwNs3sol3ues';
const C17_SHEET_ID = '1_tx78gST0DRuQbljV4jSrMMJzpbtHG3bO2aLS3UHIQo';
const TABS = [
  { collection: '15', sheetId: SHEET_ID, gid: '653726616' },
  { collection: '16', sheetId: SHEET_ID, gid: '1272993558' },
  { collection: '17', sheetId: C17_SHEET_ID, gid: '0' },
  { collection: '18', sheetId: SHEET_ID, gid: '179777222' },
] as const;
const CACHE_MS = 5 * 60_000;
let cache: (CollectionCatalog & { expiresAt: number }) | null = null;
let inFlight: Promise<CollectionCatalog> | null = null;

function costValue(value: string) {
  if (!/\d/.test(value)) return null;
  const parsed = Number(value.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function catalogEntry(collection: CatalogEntry['collection'], product: string, color: string, cost: number | null): CatalogEntry {
  return { collection, product, color, cost, productKey: normalizeProductName(product), colorKey: normalizeProductName(color) };
}

function snapshotEntries(collection: CatalogEntry['collection']) {
  return COLLECTION_SNAPSHOT
    .filter(([number]) => String(number) === collection)
    .map(([, product, color, cost]) => catalogEntry(collection, product, color, cost));
}

async function readTab(collection: CatalogEntry['collection'], sheetId: string, gid: string) {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
  const response = await fetch(url, { headers: { accept: 'text/csv' }, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`A coleção ${collection} respondeu com HTTP ${response.status}.`);
  const rows = parseCsv(await response.text());
  const header = (rows[0] || []).map(normalizeProductName);
  if (!['NOME OFICIAL', 'PRODUTO'].includes(header[1]) || header[2] !== 'COR' || header[3] !== 'CMV') {
    throw new Error(`As colunas da coleção ${collection} não correspondem a Produto, Cor e CMV.`);
  }
  return rows.slice(1).flatMap((row) => {
    const product = (row[1] || '').trim();
    const color = (row[2] || '').trim();
    const cost = costValue(row[3] || '');
    return product && color ? [catalogEntry(collection, product, color, cost)] : [];
  });
}

function buildCatalog(entries: CatalogEntry[], stale: boolean): CollectionCatalog {
  const entriesByProduct = new Map<string, CatalogEntry[]>();
  const costsByProductColor = new Map<string, Set<number | null>>();
  for (const entry of entries) {
    entriesByProduct.set(entry.productKey, [...(entriesByProduct.get(entry.productKey) || []), entry]);
    const key = `${entry.productKey}|${entry.colorKey}`;
    const values = costsByProductColor.get(key) || new Set<number | null>();
    values.add(entry.cost);
    costsByProductColor.set(key, values);
  }
  const unambiguousCosts = new Map<string, number>();
  for (const [key, values] of costsByProductColor) {
    const value = [...values][0];
    if (values.size === 1 && value != null) unambiguousCosts.set(key, value);
  }
  return {
    entriesByProduct,
    productKeys: [...entriesByProduct.keys()].sort((a, b) => b.length - a.length),
    unambiguousCosts,
    updatedAt: new Date().toISOString(),
    stale,
  };
}

export async function getCollectionCatalog(): Promise<CollectionCatalog> {
  if (cache && cache.expiresAt > Date.now()) return cache;
  if (!inFlight) {
    inFlight = Promise.all(TABS.map(async (tab) => {
      try {
        return { entries: await readTab(tab.collection, tab.sheetId, tab.gid), stale: false };
      } catch {
        return { entries: snapshotEntries(tab.collection), stale: true };
      }
    })).then((tabs) => {
      const result = buildCatalog(tabs.flatMap((tab) => tab.entries), tabs.some((tab) => tab.stale));
      cache = { ...result, expiresAt: Date.now() + CACHE_MS };
      return result;
    }).finally(() => { inFlight = null; });
  }
  return inFlight;
}

export function identifyCatalogProduct(catalog: CollectionCatalog, description: string) {
  const normalized = normalizeProductName(description);
  const productKey = catalog.productKeys.find((key) => normalized === key || normalized.startsWith(`${key} `));
  if (!productKey) return null;
  const entries = catalog.entriesByProduct.get(productKey) || [];
  const remainder = normalized.slice(productKey.length).trim();
  const colors = [...new Set(entries.map((entry) => entry.colorKey))].sort((a, b) => b.length - a.length);
  const colorKey = colors.find((color) => ` ${remainder} `.includes(` ${color} `));
  const matched = colorKey ? entries.filter((entry) => entry.colorKey === colorKey) : entries;
  const collections = new Set(matched.map((entry) => entry.collection));
  const display = matched[0] || entries[0];
  return {
    product: display.product,
    color: colorKey ? display.color : 'Sem cor',
    collection: collections.size === 1 ? [...collections][0] : 'other' as ProductCollection,
    ambiguous: collections.size > 1,
  };
}
