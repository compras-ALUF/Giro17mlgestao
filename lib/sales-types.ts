export type StoreId = 'all' | 'jardins' | 'escritorio' | 'jk';
export type CollectionId = 'all' | '15' | '16' | '17' | '18';

export type SalesSummary = {
  totalSold: number;
  piecesSold: number;
  averageSize: string;
  averageTicket: number;
  topColor: string;
  orders: number;
};

export type ProductSale = {
  name: string;
  quantity: number;
  revenue: number;
  share: number;
};

export type StoreSale = {
  store: Exclude<StoreId, 'all'>;
  label: string;
  revenue: number;
  pieces: number;
  orders: number;
};

export type SellerSale = {
  name: string;
  pieces: number;
  revenue: number;
  orders: number;
};

export type SalesResponse = {
  summary: SalesSummary;
  products: ProductSale[];
  stores: StoreSale[];
  sellers: SellerSale[];
  updatedAt: string;
  periodLabel: string;
  collectionLabel: string;
  warnings?: string[];
  syncing?: boolean;
};
