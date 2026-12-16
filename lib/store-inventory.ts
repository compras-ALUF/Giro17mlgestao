import { normalizeProductName } from './collection-17';
import { parseCsv } from './shipments';

export type StoreInventoryItem = {
  store: 'jardins' | 'jk';
  product: string;
  productKey: string;
  entries: number;
  exits: number;
  quantity: number;
};

const SHEET_ID = '1dQoaCDX_hxEPFTunB3o6p7Cm_pHHSPUFKIUoRnaL9qw';
const SHEET_GID = '2140921671';
export const INVENTORY_START = new Date(2026, 5, 1);
const CACHE_MS = 3 * 60_000;

let cache: { items: StoreInventoryItem[]; updatedAt: string; expiresAt: number } | null = null;
let inFlight: Promise<{ items: StoreInventoryItem[]; updatedAt: string; stale: boolean }> | null = null;

function quantity(value: string) {
  const parsed = Number(value.trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchStoreSheet() {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${SHEET_GID}`;
  const response = await fetch(url, { headers: { accept: 'text/csv' }, cache: 'no-store' });
  if (!response.ok) throw new Error(`A aba LOJAS da planilha de estoque respondeu com HTTP ${response.status}.`);
  const rows = parseCsv(await response.text());
  const headers = rows[0]?.map(normalizeProductName) || [];
  if (headers[0] !== 'LOJA' || headers[2] !== 'PRODUTO' || headers[3] !== 'ENTRADA' || headers[4] !== 'SAIDA') {
    throw new Error('As colunas A, C, D e E da aba LOJAS não correspondem a Loja, Produto, Entrada e Saída.');
  }

  const items: StoreInventoryItem[] = [];
  for (const row of rows.slice(1)) {
    const storeName = normalizeProductName(row[0] || '');
    if (storeName !== 'JARDINS' && storeName !== 'JK') continue;
    const store = storeName === 'JARDINS' ? 'jardins' : 'jk';
    const product = (row[2] || '').replace(/\s+/g, ' ').trim();
    if (!product) continue;
    const entries = quantity(row[3] || '0');
    const exits = quantity(row[4] || '0');
    if (entries == null || exits == null) {
      throw new Error(`Há uma quantidade inválida na aba LOJAS para ${product} (${storeName}).`);
    }
    items.push({ store, product, productKey: normalizeProductName(product), entries, exits, quantity: entries - exits });
  }
  if (!items.some((item) => item.store === 'jardins') || !items.some((item) => item.store === 'jk')) {
    throw new Error('A aba LOJAS precisa conter produtos de Jardins e JK.');
  }
  return items;
}

export async function getStoreInventory() {
  if (cache && cache.expiresAt > Date.now()) return { items: cache.items, updatedAt: cache.updatedAt, stale: false };
  if (!inFlight) {
    inFlight = fetchStoreSheet()
      .then((items) => {
        const result = { items, updatedAt: new Date().toISOString() };
        cache = { ...result, expiresAt: Date.now() + CACHE_MS };
        return { ...result, stale: false };
      })
      .catch((error) => {
        if (cache) return { items: cache.items, updatedAt: cache.updatedAt, stale: true };
        // Keep the dashboard available when the sheet connector is temporarily
        // unavailable. The caller surfaces the stale-data warning and retries
        // on the next request.
        return { items: [], updatedAt: '', stale: true };
      })
      .finally(() => { inFlight = null; });
  }
  return inFlight;
}
