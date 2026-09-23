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
const SHEETS = [
  { store: 'jardins', gid: '2140921671' },
  { store: 'jk', gid: '0' },
] as const;
export const INVENTORY_START = new Date(2026, 5, 1);
const CACHE_MS = 3 * 60_000;

let cache: { items: StoreInventoryItem[]; updatedAt: string; expiresAt: number } | null = null;
let inFlight: Promise<{ items: StoreInventoryItem[]; updatedAt: string; stale: boolean }> | null = null;

function quantity(value: string) {
  const parsed = Number(value.trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchStoreSheet(store: 'jardins' | 'jk', gid: string) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`;
  const response = await fetch(url, { headers: { accept: 'text/csv' }, cache: 'no-store' });
  if (!response.ok) throw new Error(`A aba ${store === 'jk' ? 'JK' : 'Jardins'} da planilha de estoque respondeu com HTTP ${response.status}.`);
  const rows = parseCsv(await response.text());
  const headers = rows[0]?.map(normalizeProductName) || [];
  if (headers[1] !== 'PRODUTO' || headers[2] !== 'ENTRADAS' || headers[3] !== 'SAIDAS') {
    throw new Error(`As colunas B, C e D da aba ${store === 'jk' ? 'JK' : 'Jardins'} não correspondem a Produto, Entradas e Saídas.`);
  }

  const items: StoreInventoryItem[] = [];
  for (const row of rows.slice(1)) {
    const product = (row[1] || '').replace(/\s+/g, ' ').trim();
    if (!product) continue;
    const entries = quantity(row[2] || '0');
    const exits = quantity(row[3] || '0');
    if (entries == null || exits == null) {
      throw new Error(`Há uma quantidade inválida na aba ${store === 'jk' ? 'JK' : 'Jardins'} para ${product}.`);
    }
    items.push({ store, product, productKey: normalizeProductName(product), entries, exits, quantity: entries - exits });
  }
  if (!items.length) throw new Error(`A aba ${store === 'jk' ? 'JK' : 'Jardins'} não contém produtos.`);
  return items;
}

export async function getStoreInventory() {
  if (cache && cache.expiresAt > Date.now()) return { items: cache.items, updatedAt: cache.updatedAt, stale: false };
  if (!inFlight) {
    inFlight = Promise.all(SHEETS.map(({ store, gid }) => fetchStoreSheet(store, gid)))
      .then((sheets) => {
        const result = { items: sheets.flat(), updatedAt: new Date().toISOString() };
        cache = { ...result, expiresAt: Date.now() + CACHE_MS };
        return { ...result, stale: false };
      })
      .catch((error) => {
        if (cache) return { items: cache.items, updatedAt: cache.updatedAt, stale: true };
        throw error;
      })
      .finally(() => { inFlight = null; });
  }
  return inFlight;
}
