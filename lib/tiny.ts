import { normalizeProductName } from './collection-17';
import { getCollectionCatalog, identifyCatalogProduct, type CollectionCatalog } from './collection-catalog';
import { readPersistentCache, writePersistentCache, writePersistentCacheStrict } from './persistent-cache';
import type {
  CollectionId,
  ProductSale,
  SellerSale,
  SalesResponse,
  StoreId,
  StoreSale,
} from './sales-types';
import type { SoldItemEvent, TurnoverStoreId } from './turnover-types';

type TinyItem = {
  codigo?: string;
  descricao?: string;
  quantidade?: string | number;
  valor_unitario?: string | number;
  info_adicional?: string;
};

type TinyOrderSummary = {
  id: string | number;
  numero?: string | number;
  data_pedido?: string;
  situacao?: string;
};

type TinyOrder = TinyOrderSummary & {
  itens?: Array<{ item: TinyItem }>;
  id_vendedor?: string | number;
  nome_vendedor?: string;
  ecommerce?: {
    nomeEcommerce?: string;
    canalVenda?: string;
  };
};

type TinyEnvelope = {
  retorno?: {
    status?: string;
    pagina?: number;
    numero_paginas?: number;
    pedidos?: Array<{ pedido: TinyOrderSummary }>;
    pedido?: TinyOrder;
    erros?: Array<{ erro: string }>;
  };
};

const STORE_CONFIG = {
  jardins: { label: 'Jardins', env: 'TINY_TOKEN_JARDINS' },
  escritorio: { label: 'E-commerce', env: 'TINY_TOKEN_ESCRITORIO' },
  jk: { label: 'JK', env: 'TINY_TOKEN_JK' },
} as const;

const STORE_SITUATIONS = {
  jardins: ['aprovado', 'faturado'],
  escritorio: ['aprovado', 'preparando_envio', 'faturado', 'pronto_envio', 'enviado', 'entregue'],
  jk: ['aprovado', 'faturado'],
} as const;
const SIZE_SCALE = ['PP', 'P', 'M', 'G', 'GG', 'XGG'];
const MINUTE_MS = 60_000;
const DEFAULT_API_LIMIT = 20;
const orderCache = new Map<string, { orders: TinyOrder[]; expiresAt: number }>();
const inFlightLoads = new Map<string, Promise<TinyOrder[]>>();
const tokenQueues = new Map<string, Promise<unknown>>();
const tokenLimits = new Map<string, number>();
const nextRequestAt = new Map<string, number>();
const COLORS = [
  'PRETO', 'BRANCO', 'OFF WHITE', 'OFFWHITE', 'CREME', 'BEGE', 'NUDE',
  'MARROM', 'CARAMELO', 'VERMELHO', 'VINHO', 'ROSA', 'LARANJA', 'AMARELO',
  'VERDE', 'AZUL', 'AZUL MARINHO', 'MARINHO', 'ROXO', 'LILAS', 'CINZA',
  'PRATA', 'DOURADO', 'JEANS', 'ESTAMPADO',
].sort((a, b) => b.length - a.length);

function env(name: string) {
  return process.env[name];
}

function tinyError(data: TinyEnvelope) {
  return data.retorno?.erros?.map((item) => item.erro).join('; ') || 'Falha na resposta do Tiny';
}

function isEmptySearch(data: TinyEnvelope) {
  return data.retorno?.status === 'Erro' &&
    data.retorno.erros?.some((item) => item.erro.toLocaleLowerCase('pt-BR').includes('não retornou registros'));
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function tinyRequest<T extends TinyEnvelope>(endpoint: string, token: string, params: Record<string, string>) {
  const previous = tokenQueues.get(token) || Promise.resolve();
  const request = previous.catch(() => undefined).then(async () => {
    const delay = Math.max(0, (nextRequestAt.get(token) || 0) - Date.now());
    if (delay) await wait(delay);

    const body = new URLSearchParams({ token, formato: 'JSON', ...params });
    const response = await fetch(`https://api.tiny.com.br/api2/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body,
    });
    const reportedLimit = Number(response.headers.get('x-limit-api'));
    if (Number.isFinite(reportedLimit) && reportedLimit > 0) tokenLimits.set(token, reportedLimit);
    const limit = tokenLimits.get(token) || DEFAULT_API_LIMIT;
    nextRequestAt.set(token, Date.now() + Math.ceil((MINUTE_MS / limit) * 1.08));

    if (!response.ok) throw new Error(`Tiny respondeu com HTTP ${response.status}`);
    const data = (await response.json()) as T;
    if (data.retorno?.status !== 'OK' && !(endpoint === 'pedidos.pesquisa.php' && isEmptySearch(data))) {
      throw new Error(tinyError(data));
    }
    return data;
  });
  tokenQueues.set(token, request.then(() => undefined, () => undefined));
  return request;
}

async function listOrders(store: Exclude<StoreId, 'all'>, token: string, start: string, end: string) {
  const byId = new Map<string, TinyOrderSummary>();
  for (const situation of STORE_SITUATIONS[store]) {
    let page = 1;
    let totalPages = 1;
    do {
      const data = await tinyRequest<TinyEnvelope>('pedidos.pesquisa.php', token, {
        dataInicial: start,
        dataFinal: end,
        situacao: situation,
        pagina: String(page),
      });
      for (const wrapper of data.retorno?.pedidos || []) {
        const order = wrapper.pedido;
        byId.set(String(order.id), order);
      }
      totalPages = Number(data.retorno?.numero_paginas || 1);
      page += 1;
    } while (page <= totalPages);
  }
  return [...byId.values()];
}

async function getOrderDetails(token: string, orders: TinyOrderSummary[]) {
  const details: TinyOrder[] = [];
  for (const order of orders) {
    const data = await tinyRequest<TinyEnvelope>('pedido.obter.php', token, { id: String(order.id) });
    if (data.retorno?.pedido) details.push(data.retorno.pedido);
  }
  return details;
}

type SalesOrderProgress = {
  version: number;
  orders: TinyOrderSummary[];
  situationIndex: number;
  page: number;
  totalPages: number;
  listingComplete: boolean;
  nextIndex: number;
  details: TinyOrder[];
};

const SALES_SYNC_VERSION = 2;
const SALES_DETAIL_BATCH = 8;

/**
 * Sincroniza detalhes em lotes. O Tiny exige uma chamada para cada pedido e o
 * Workers Free encerra uma invocação após 50 sub-requisições. O progresso fica
 * no D1 para que a próxima chamada continue de onde parou.
 */
export async function syncSalesStoreChunk(
  store: Exclude<StoreId, 'all'>,
  month: string,
  token: string,
  start: string,
  end: string,
  forceRefresh = false,
) {
  const progressKey = `sales-progress:${store}:${month}`;
  const ordersKey = `sales-orders:${store}:${month}`;
  let progress = await readPersistentCache<SalesOrderProgress>(progressKey);

  if (forceRefresh && progress) {
    progress = null;
    await writePersistentCache(progressKey, null);
  }
  if (!progress || progress.version !== SALES_SYNC_VERSION) {
    progress = {
      version: SALES_SYNC_VERSION,
      orders: [],
      situationIndex: 0,
      page: 1,
      totalPages: 1,
      listingComplete: false,
      nextIndex: 0,
      details: [],
    };
  }

  // Uma página por invocação evita que uma conta com muitos pedidos estoure o
  // limite antes mesmo de começar a consultar os detalhes.
  if (!progress.listingComplete) {
    const situation = STORE_SITUATIONS[store][progress.situationIndex];
    const data = await tinyRequest<TinyEnvelope>('pedidos.pesquisa.php', token, {
      dataInicial: start,
      dataFinal: end,
      situacao: situation,
      pagina: String(progress.page),
    });
    const known = new Set(progress.orders.map((order) => String(order.id)));
    for (const wrapper of data.retorno?.pedidos || []) {
      if (!known.has(String(wrapper.pedido.id))) progress.orders.push(wrapper.pedido);
    }
    progress.totalPages = Number(data.retorno?.numero_paginas || 1);
    if (progress.page >= progress.totalPages) {
      progress.situationIndex += 1;
      progress.page = 1;
      progress.totalPages = 1;
    } else {
      progress.page += 1;
    }
    if (progress.situationIndex >= STORE_SITUATIONS[store].length) progress.listingComplete = true;
    await writePersistentCacheStrict(progressKey, progress);
    return { complete: false, processed: 0, total: progress.orders.length };
  }

  const batch = progress.orders.slice(progress.nextIndex, progress.nextIndex + SALES_DETAIL_BATCH);
  const details = await getOrderDetails(token, batch);
  progress.details.push(...details);
  progress.nextIndex += batch.length;

  if (progress.nextIndex < progress.orders.length) {
    await writePersistentCacheStrict(progressKey, progress);
    return { complete: false, processed: progress.nextIndex, total: progress.orders.length };
  }

  const storeOrders = store === 'escritorio' ? progress.details.filter(isDizyCommerceOrder) : progress.details;
  orderCache.set(`${store}:${month}`, { orders: storeOrders, expiresAt: Date.now() + cacheDuration(month) });
  await writePersistentCacheStrict(ordersKey, storeOrders);
  await writePersistentCache(progressKey, null);
  return { complete: true, processed: progress.nextIndex, total: progress.orders.length };
}

function cacheDuration(month: string) {
  const now = new Date();
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return month === current ? 15 * 60_000 : 24 * 60 * 60_000;
}

function isDizyCommerceOrder(order: TinyOrder) {
  const ecommerceName = normalizeProductName(order.ecommerce?.nomeEcommerce || '');
  const salesChannel = normalizeProductName(order.ecommerce?.canalVenda || '');
  return ecommerceName.includes('DIZY') || salesChannel.includes('DIZY');
}

async function loadStoreOrders(
  store: Exclude<StoreId, 'all'>,
  month: string,
  token: string,
  start: string,
  end: string,
) {
  const key = `${store}:${month}`;
  const cached = orderCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return { orders: cached.orders, stale: false };

  const persisted = await readPersistentCache<TinyOrder[]>(`sales-orders:${store}:${month}`);
  if (persisted) {
    orderCache.set(key, { orders: persisted, expiresAt: Date.now() + cacheDuration(month) });
    return { orders: persisted, stale: false };
  }

  let pending = inFlightLoads.get(key);
  if (!pending) {
    pending = (async () => {
      const orders = await listOrders(store, token, start, end);
      const details = await getOrderDetails(token, orders);
      const storeOrders = store === 'escritorio' ? details.filter(isDizyCommerceOrder) : details;
      orderCache.set(key, { orders: storeOrders, expiresAt: Date.now() + cacheDuration(month) });
      return storeOrders;
    })();
    inFlightLoads.set(key, pending);
    void pending.finally(() => inFlightLoads.delete(key)).catch(() => undefined);
  }

  try {
    return { orders: await pending, stale: false };
  } catch (error) {
    if (cached) return { orders: cached.orders, stale: true };
    throw error;
  }
}

function numberValue(value: string | number | undefined) {
  if (typeof value === 'number') return value;
  if (!value) return 0;
  return Number(String(value).replace(',', '.')) || 0;
}

function extractSize(item: TinyItem) {
  const source = normalizeProductName(`${item.info_adicional || ''} ${item.descricao || ''} ${item.codigo || ''}`);
  const match = source.match(/(?:^| )(XGG|GG|PP|P|M|G|U|3[2468]|4[02468]|5[0246])(?: |$)/);
  return match?.[1] || null;
}

function extractColor(item: TinyItem) {
  const source = normalizeProductName(`${item.info_adicional || ''} ${item.descricao || ''}`);
  return COLORS.find((color) => source.includes(` ${color} `) || source.endsWith(` ${color}`)) || null;
}

export function displayProductName(description: string) {
  let name = description.replace(/\s*-\s*(?:XGG|GG|PP|P|M|G|U|3[2468]|4[02468]|5[0246])\s*$/i, '').trim();
  const normalized = normalizeProductName(name);
  const color = COLORS.find((candidate) => normalized.endsWith(` ${candidate}`));
  if (color) name = name.slice(0, name.length - color.length).trim();
  return name;
}

function summarizeStore(store: Exclude<StoreId, 'all'>, orders: TinyOrder[], collection: CollectionId, catalog: CollectionCatalog | null) {
  let revenue = 0;
  let pieces = 0;
  const orderIds = new Set<string>();
  const products = new Map<string, { quantity: number; revenue: number }>();
  const numericSizes: number[] = [];
  const letterSizes: number[] = [];
  const colors = new Map<string, number>();
  const sellers = new Map<string, { name: string; pieces: number; revenue: number; orderIds: Set<string> }>();

  for (const order of orders) {
    for (const wrapper of order.itens || []) {
      const item = wrapper.item;
      const description = item.descricao || 'Produto sem descrição';
      if (collection !== 'all' && (!catalog || identifyCatalogProduct(catalog, description)?.collection !== collection)) continue;
      const quantity = numberValue(item.quantidade);
      const itemRevenue = quantity * numberValue(item.valor_unitario);
      if (quantity <= 0) continue;
      pieces += quantity;
      revenue += itemRevenue;
      orderIds.add(String(order.id));
      const productName = displayProductName(description);
      const current = products.get(productName) || { quantity: 0, revenue: 0 };
      current.quantity += quantity;
      current.revenue += itemRevenue;
      products.set(productName, current);
      const size = extractSize(item);
      if (size) {
        for (let i = 0; i < quantity; i += 1) {
          if (/^\d+$/.test(size)) numericSizes.push(Number(size));
          else if (SIZE_SCALE.includes(size)) letterSizes.push(SIZE_SCALE.indexOf(size));
        }
      }
      const color = extractColor(item);
      if (color) colors.set(color, (colors.get(color) || 0) + quantity);
      const sellerName = order.nome_vendedor?.trim() || 'Sem vendedor informado';
      const sellerKey = normalizeProductName(sellerName);
      const seller = sellers.get(sellerKey) || { name: sellerName, pieces: 0, revenue: 0, orderIds: new Set<string>() };
      seller.pieces += quantity;
      seller.revenue += itemRevenue;
      seller.orderIds.add(String(order.id));
      sellers.set(sellerKey, seller);
    }
  }

  return { store, revenue, pieces, orders: orderIds.size, products, numericSizes, letterSizes, colors, sellers };
}

export async function getSales(month: string, storeFilter: StoreId, collection: CollectionId): Promise<SalesResponse> {
  // The sales dashboard is intentionally restricted to the C17 catalog.
  const selectedCollection: CollectionId = '17';
  const [year, monthNumber] = month.split('-').map(Number);
  if (!year || !monthNumber || monthNumber < 1 || monthNumber > 12) throw new Error('Mês inválido');
  const lastDay = new Date(year, monthNumber, 0).getDate();
  const start = `01/${String(monthNumber).padStart(2, '0')}/${year}`;
  const end = `${String(lastDay).padStart(2, '0')}/${String(monthNumber).padStart(2, '0')}/${year}`;
  const stores = (Object.keys(STORE_CONFIG) as Array<Exclude<StoreId, 'all'>>).filter(
    (store) => storeFilter === 'all' || store === storeFilter,
  );
  const warnings: string[] = [];
  const catalog = await getCollectionCatalog();

  const summaries = await Promise.all(
    stores.map(async (store) => {
      const config = STORE_CONFIG[store];
      const token = env(config.env);
      if (!token) throw new Error(`A integração da loja ${config.label} ainda não foi configurada.`);
      try {
        const result = await loadStoreOrders(store, month, token, start, end);
        if (result.stale) warnings.push(`${config.label}: exibindo a última atualização salva enquanto o Tiny se recupera`);
        return summarizeStore(store, result.orders, selectedCollection, catalog);
      } catch (error) {
        warnings.push(`${config.label}: ${error instanceof Error ? error.message : 'erro de integração'}`);
        return summarizeStore(store, [], selectedCollection, catalog);
      }
    }),
  );

  const totalRevenue = summaries.reduce((sum, item) => sum + item.revenue, 0);
  const totalPieces = summaries.reduce((sum, item) => sum + item.pieces, 0);
  const totalOrders = summaries.reduce((sum, item) => sum + item.orders, 0);
  const numericSizes = summaries.flatMap((item) => item.numericSizes);
  const letterSizes = summaries.flatMap((item) => item.letterSizes);
  const averageNumericSize = numericSizes.length
    ? Math.round(numericSizes.reduce((sum, value) => sum + value, 0) / numericSizes.length)
    : null;
  const averageLetterSize = letterSizes.length
    ? Math.round(letterSizes.reduce((sum, value) => sum + value, 0) / letterSizes.length)
    : -1;
  const colorTotals = new Map<string, number>();
  const productTotals = new Map<string, { quantity: number; revenue: number }>();
  const sellerTotals = new Map<string, { name: string; pieces: number; revenue: number; orders: number }>();
  for (const summary of summaries) {
    for (const [color, quantity] of summary.colors) colorTotals.set(color, (colorTotals.get(color) || 0) + quantity);
    for (const [name, values] of summary.products) {
      const current = productTotals.get(name) || { quantity: 0, revenue: 0 };
      current.quantity += values.quantity;
      current.revenue += values.revenue;
      productTotals.set(name, current);
    }
    for (const [key, seller] of summary.sellers) {
      const current = sellerTotals.get(key) || { name: seller.name, pieces: 0, revenue: 0, orders: 0 };
      current.pieces += seller.pieces;
      current.revenue += seller.revenue;
      current.orders += seller.orderIds.size;
      sellerTotals.set(key, current);
    }
  }
  const topColor = [...colorTotals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Não informada';
  const products: ProductSale[] = [...productTotals.entries()]
    .map(([name, values]) => ({ ...values, name, share: totalPieces ? (values.quantity / totalPieces) * 100 : 0 }))
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 8);
  const storeSales: StoreSale[] = summaries.map((summary) => ({
    store: summary.store,
    label: STORE_CONFIG[summary.store].label,
    revenue: summary.revenue,
    pieces: summary.pieces,
    orders: summary.orders,
  }));
  const sellers: SellerSale[] = [...sellerTotals.values()]
    .sort((a, b) => b.revenue - a.revenue || b.pieces - a.pieces);
  const periodLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
    new Date(year, monthNumber - 1, 1),
  );

  return {
    summary: {
      totalSold: totalRevenue,
      piecesSold: totalPieces,
      averageSize: numericSizes.length >= letterSizes.length && averageNumericSize
        ? String(averageNumericSize)
        : averageLetterSize >= 0 ? SIZE_SCALE[averageLetterSize] : '—',
      averageTicket: totalOrders ? totalRevenue / totalOrders : 0,
      topColor,
      orders: totalOrders,
    },
    products,
    stores: storeSales,
    sellers,
    updatedAt: new Date().toISOString(),
    periodLabel,
    collectionLabel: 'Coleção 17',
    warnings: warnings.length ? warnings : undefined,
  };
}

export async function getSoldItemEventsForPeriod(
  store: Exclude<TurnoverStoreId, 'all'>,
  periodKey: string,
  start: string,
  end: string,
) {
  const warnings: string[] = [];
  const config = STORE_CONFIG[store];
  const token = env(config.env);
  if (!token) throw new Error(`A integração da loja ${config.label} ainda não foi configurada.`);
  const result = await loadStoreOrders(store, periodKey, token, start, end);
  if (result.stale) warnings.push(`${config.label}: usando a última atualização salva para ${periodKey}`);
  return { events: soldEventsFromOrders(store, result.orders), warnings };
}

function soldEventsFromOrders(store: Exclude<TurnoverStoreId, 'all'>, orders: TinyOrder[]): SoldItemEvent[] {
  return orders.flatMap((order) => {
    const [day, orderMonth, orderYear] = String(order.data_pedido || '').split('/').map(Number);
    const date = new Date(orderYear, orderMonth - 1, day);
    if (!day || !orderMonth || !orderYear || Number.isNaN(date.getTime())) return [];
    return (order.itens || []).flatMap((wrapper) => {
      const item = wrapper.item;
      const quantity = numberValue(item.quantidade);
      if (quantity <= 0 || !item.descricao) return [];
      return [{
        store,
        productKey: normalizeProductName(item.descricao),
        date,
        quantity,
        revenue: quantity * numberValue(item.valor_unitario),
      } satisfies SoldItemEvent];
      });
  });
}

type TurnoverProgress = {
  version: number;
  orders: TinyOrderSummary[];
  nextIndex: number;
  events: Array<Omit<SoldItemEvent, 'date'> & { date: string }>;
};

// A bounded batch keeps each Worker request short and saves progress between requests.
export async function getSoldItemEventsChunk(
  store: Exclude<TurnoverStoreId, 'all'>,
  month: string,
  start: string,
  end: string,
  version: number,
) {
  const config = STORE_CONFIG[store];
  const token = env(config.env);
  if (!token) throw new Error(`A integração da loja ${config.label} ainda não foi configurada.`);
  const progressKey = `turnover-progress:${store}:${month}`;
  let progress = await readPersistentCache<TurnoverProgress>(progressKey);
  if (!progress || progress.version !== version) {
    const orders = await listOrders(store, token, start, end);
    progress = { version, orders, nextIndex: 0, events: [] };
    await writePersistentCacheStrict(progressKey, progress);
  }
  const batch = progress.orders.slice(progress.nextIndex, progress.nextIndex + 5);
  const details = await getOrderDetails(token, batch);
  const eligible = store === 'escritorio' ? details.filter(isDizyCommerceOrder) : details;
  progress.events.push(...soldEventsFromOrders(store, eligible).map((event) => ({ ...event, date: event.date.toISOString() })));
  progress.nextIndex += batch.length;
  await writePersistentCacheStrict(progressKey, progress);
  return {
    complete: progress.nextIndex >= progress.orders.length,
    events: progress.events,
    processed: progress.nextIndex,
    total: progress.orders.length,
    warnings: [] as string[],
  };
}
