export type TurnoverStoreId = 'all' | 'jardins' | 'escritorio' | 'jk';
export type TurnoverCollectionId = '15' | '16' | '17' | '18' | 'other';

export type TurnoverRow = {
  product: string;
  baseProduct: string;
  color: string;
  collection: TurnoverCollectionId;
  store: Exclude<TurnoverStoreId, 'all'>;
  storeLabel: string;
  inventoryTracked: boolean;
  sent: number;
  inventorySold: number;
  received: number;
  sold: number;
  currentStock: number;
  turnoverRate: number;
  averageDays: number | null;
  timedSold: number;
  timedGrossProfit: number | null;
  salesByDate: Record<string, number>;
  weightedDaysByDate: Record<string, number>;
  netRevenue: number;
  cmv: number | null;
  inventoryCost: number | null;
  grossProfit: number | null;
  grossMargin: number | null;
  grossProfitPerDay: number | null;
  missingCost: boolean;
};

export type TurnoverResponse = {
  summary: {
    sent: number;
    inventorySold: number;
    sold: number;
    currentStock: number;
    turnoverRate: number;
    averageDays: number | null;
    netRevenue: number;
    cmv: number | null;
    grossProfit: number | null;
    grossMargin: number | null;
    grossProfitPerDay: number | null;
    missingCostRows: number;
  };
  rows: TurnoverRow[];
  sheetUpdatedAt: string;
  updatedAt: string;
  warnings?: string[];
  pendingSyncs?: Array<{
    store: Exclude<TurnoverStoreId, 'all'>;
    month: string;
  }>;
  syncPlan?: Array<{
    store: Exclude<TurnoverStoreId, 'all'>;
    month: string;
  }>;
  pendingInventorySyncs?: Array<{ product: string }>;
  inventorySyncPlan?: Array<{ product: string }>;
};

export type Shipment = {
  // A aba Produtos C17 consolida as entradas das lojas e não possui coluna de
  // loja; nesse caso usamos "all" apenas para o cálculo de tempo em estoque.
  store: TurnoverStoreId;
  product: string;
  productKey: string;
  date: Date;
  quantity: number;
};

export type SoldItemEvent = {
  store: Exclude<TurnoverStoreId, 'all'>;
  productKey: string;
  date: Date;
  quantity: number;
  revenue: number;
};
