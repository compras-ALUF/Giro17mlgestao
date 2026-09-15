export type TurnoverStoreId = 'all' | 'jardins' | 'jk';

export type TurnoverRow = {
  product: string;
  baseProduct: string;
  color: string;
  store: Exclude<TurnoverStoreId, 'all'>;
  storeLabel: string;
  sent: number;
  sold: number;
  currentStock: number;
  turnoverRate: number;
  averageDays: number | null;
  salesByDate: Record<string, number>;
  weightedDaysByDate: Record<string, number>;
};

export type TurnoverResponse = {
  summary: {
    sent: number;
    sold: number;
    currentStock: number;
    turnoverRate: number;
    averageDays: number | null;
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
};

export type Shipment = {
  store: Exclude<TurnoverStoreId, 'all'>;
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
};
