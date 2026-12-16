import { collection17ProductIdentity, normalizeProductName } from './collection-17';
import { readPersistentCache, writePersistentCache } from './persistent-cache';
import { selectTinyV3Deposit, tinyV3Request, type TinyV3Deposit } from './tiny-v3';
import type { Shipment } from './turnover-types';

const CACHE_VERSION = 1;
const CACHE_TTL_MS = 30 * 60_000;
const HISTORY_START = '2020-01-01';
const PAGE_LIMIT = 100;

type TinyProduct = {
  id?: number;
  sku?: string;
  descricao?: string;
  tipoVariacao?: string | null;
};

type TinyMovement = {
  id?: number | null;
  idProduto?: number | null;
  idDeposito?: number | null;
  tipo?: string | null;
  quantidade?: number | null;
  data?: string | null;
  observacao?: string | null;
  origem?: string | null;
  origemDescricao?: string | null;
  idOrigem?: number | null;
  objOrigem?: string | null;
};

type Paginated<T> = {
  itens?: T[];
  paginacao?: { limit?: number; offset?: number; total?: number };
};

type CachedInventoryProduct = {
  version: number;
  product: string;
  shipments: Array<Omit<Shipment, 'date'> & { date: string }>;
  updatedAt: string;
  warning?: string;
};

export type JardinsInventorySyncItem = { product: string };

function cacheKey(product: string) {
  return `tiny-v3-inventory:jardins:v${CACHE_VERSION}:${normalizeProductName(product)}`;
}

function parseTinyDate(value?: string | null) {
  if (!value) return null;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function emptyLink(value: unknown) {
  return value == null || value === '' || value === 0;
}

function isUnlinkedExit(movement: TinyMovement) {
  return movement.tipo === 'S'
    && emptyLink(movement.origem)
    && emptyLink(movement.origemDescricao)
    && emptyLink(movement.idOrigem)
    && emptyLink(movement.objOrigem);
}

async function selectedDeposit(store: 'jardins' | 'jk') {
  const key = `tiny-v3-deposit:${store}:v1`;
  const cached = await readPersistentCache<{ deposit: TinyV3Deposit; updatedAt: string }>(key);
  if (cached?.deposit && Date.now() - new Date(cached.updatedAt).getTime() < 6 * 60 * 60_000) return cached.deposit;
  const deposits = await tinyV3Request<TinyV3Deposit[]>(store, '/depositos');
  const deposit = selectTinyV3Deposit(store, deposits);
  if (!deposit) throw new Error(`Nenhum depósito de estoque foi encontrado na conta Tiny ${store === 'jardins' ? 'Jardins' : 'JK'}.`);
  await writePersistentCache(key, { deposit, updatedAt: new Date().toISOString() });
  return deposit;
}

async function listProducts(store: 'jardins' | 'jk', name: string) {
  const items: TinyProduct[] = [];
  let offset = 0;
  for (let page = 0; page < 10; page += 1) {
    const payload = await tinyV3Request<Paginated<TinyProduct>>(store, '/produtos', new URLSearchParams({
      nome: name,
      situacao: 'A',
      limit: String(PAGE_LIMIT),
      offset: String(offset),
    }));
    const pageItems = payload.itens || [];
    items.push(...pageItems);
    const total = Number(payload.paginacao?.total) || items.length;
    if (!pageItems.length || items.length >= total || pageItems.length < PAGE_LIMIT) break;
    offset += pageItems.length;
  }
  return items;
}

async function listMovements(store: 'jardins' | 'jk', productId: number, depositId: number) {
  const items: TinyMovement[] = [];
  let offset = 0;
  const today = new Date().toISOString().slice(0, 10);
  for (let page = 0; page < 50; page += 1) {
    const payload = await tinyV3Request<Paginated<TinyMovement>>(
      store,
      `/estoque/${productId}/logs-movimentacao`,
      new URLSearchParams({
        dataInicio: HISTORY_START,
        dataFim: today,
        idDeposito: String(depositId),
        limit: String(PAGE_LIMIT),
        offset: String(offset),
      }),
    );
    const pageItems = payload.itens || [];
    items.push(...pageItems);
    const total = Number(payload.paginacao?.total) || items.length;
    if (!pageItems.length || items.length >= total || pageItems.length < PAGE_LIMIT) break;
    offset += pageItems.length;
  }
  return items;
}

function remainingEntryLots(movements: TinyMovement[]) {
  const lots: Array<{ date: Date; remaining: number }> = [];
  const ordered = movements
    .map((movement) => ({ movement, date: parseTinyDate(movement.data) }))
    .filter((item): item is { movement: TinyMovement; date: Date } => Boolean(item.date))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  for (const { movement, date } of ordered) {
    const quantity = Math.abs(Number(movement.quantidade) || 0);
    if (!quantity) continue;
    if (movement.tipo === 'E') {
      lots.push({ date, remaining: quantity });
      continue;
    }
    if (!isUnlinkedExit(movement)) continue;
    let remainingExit = quantity;
    for (const lot of lots) {
      if (remainingExit <= 0) break;
      if (lot.remaining <= 0 || lot.date > date) continue;
      const used = Math.min(lot.remaining, remainingExit);
      lot.remaining -= used;
      remainingExit -= used;
    }
  }
  return lots.filter((lot) => lot.remaining > 0);
}

export async function syncJardinsV3InventoryProduct(product: string, forceRefresh = false) {
  const key = cacheKey(product);
  if (!forceRefresh) {
    const cached = await readPersistentCache<CachedInventoryProduct>(key);
    if (cached?.version === CACHE_VERSION && Date.now() - new Date(cached.updatedAt).getTime() < CACHE_TTL_MS) return cached;
  }

  const [deposit, products] = await Promise.all([selectedDeposit('jardins'), listProducts('jardins', product)]);
  const expectedProduct = normalizeProductName(product);
  const variants = products.filter((candidate) => {
    if (!candidate.id || !candidate.descricao || candidate.tipoVariacao === 'P') return false;
    const identity = collection17ProductIdentity(candidate.descricao);
    return identity && normalizeProductName(identity.product) === expectedProduct;
  });

  const shipments: Shipment[] = [];
  for (const variant of variants) {
    const identity = collection17ProductIdentity(variant.descricao || '');
    if (!variant.id || !identity) continue;
    const movements = await listMovements('jardins', variant.id, deposit.id);
    for (const lot of remainingEntryLots(movements)) {
      shipments.push({
        store: 'jardins',
        product: `${identity.product} ${identity.color}`,
        productKey: normalizeProductName(`${identity.product} ${identity.color}`),
        date: lot.date,
        quantity: lot.remaining,
      });
    }
  }

  const result: CachedInventoryProduct = {
    version: CACHE_VERSION,
    product,
    shipments: shipments.map((shipment) => ({ ...shipment, date: shipment.date.toISOString() })),
    updatedAt: new Date().toISOString(),
    warning: variants.length ? undefined : `${product}: nenhuma variante ativa correspondente foi encontrada no Tiny V3 de Jardins.`,
  };
  await writePersistentCache(key, result);
  return result;
}

export async function getJardinsV3Inventory(sheetShipments: Shipment[]) {
  const jardinsSheet = sheetShipments.filter((shipment) => shipment.store === 'jardins');
  const products = new Map<string, string>();
  for (const shipment of jardinsSheet) {
    const identity = collection17ProductIdentity(shipment.product);
    if (identity) products.set(normalizeProductName(identity.product), identity.product);
  }

  const syncPlan = [...products.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')).map((product) => ({ product }));
  const cachedProducts = await Promise.all(syncPlan.map(async ({ product }) => ({
    product,
    cached: await readPersistentCache<CachedInventoryProduct>(cacheKey(product)),
  })));
  const shipments: Shipment[] = [];
  const pendingSyncs: JardinsInventorySyncItem[] = [];
  const warnings: string[] = [];
  const cachedNames = new Set<string>();

  for (const { product, cached } of cachedProducts) {
    if (!cached || cached.version !== CACHE_VERSION) {
      pendingSyncs.push({ product });
      continue;
    }
    cachedNames.add(normalizeProductName(product));
    shipments.push(...cached.shipments.map((shipment) => ({ ...shipment, date: new Date(shipment.date) })));
    if (cached.warning) warnings.push(cached.warning);
    if (Date.now() - new Date(cached.updatedAt).getTime() >= CACHE_TTL_MS) pendingSyncs.push({ product });
  }

  // During the first V3 synchronization, keep only the missing products on the
  // previous source so the dashboard never displays a partial stock total.
  const fallback = jardinsSheet.filter((shipment) => {
    const identity = collection17ProductIdentity(shipment.product);
    return identity && !cachedNames.has(normalizeProductName(identity.product));
  });
  shipments.push(...fallback);
  if (fallback.length) warnings.push('A origem de Jardins está migrando para o Tiny V3; os produtos pendentes permanecem temporariamente com o último envio da planilha.');

  return { shipments, pendingSyncs, syncPlan, warnings };
}

/**
 * Reads typed stock exits for the C17 variants. This count is intentionally
 * separate from Tiny order sales: it is used only for the Peças vendidas
 * display, while revenue, CMV, profit and turnover keep their existing rules.
 */
export async function getTinyV3TypedExitCounts(
  store: 'jardins' | 'jk',
  productNames: string[],
) {
  const counts = new Map<string, number>();
  const deposit = await selectedDeposit(store);
  const uniqueProducts = [...new Set(productNames.map(normalizeProductName).filter(Boolean))];
  for (const productName of uniqueProducts) {
    const products = await listProducts(store, productName);
    const variants = products.filter((candidate) => {
      if (!candidate.id || !candidate.descricao || candidate.tipoVariacao === 'P') return false;
      const identity = collection17ProductIdentity(candidate.descricao);
      return identity && normalizeProductName(identity.product) === productName;
    });
    for (const variant of variants) {
      const identity = collection17ProductIdentity(variant.descricao || '');
      if (!variant.id || !identity) continue;
      const movements = await listMovements(store, variant.id, deposit.id);
      const key = `${normalizeProductName(identity.product)}|${normalizeProductName(identity.color)}`;
      const sold = movements.reduce((sum, movement) => {
        const type = String(movement.tipo || '').trim().toUpperCase();
        return type === 'S' ? sum + Math.abs(Number(movement.quantidade) || 0) : sum;
      }, 0);
      counts.set(key, (counts.get(key) || 0) + sold);
    }
  }
  return counts;
}
