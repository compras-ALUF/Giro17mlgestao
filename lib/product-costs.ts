import { normalizeProductName } from './collection-17';

const COST_SHEET_ID = '1IY26JUvRDiRzQVObKY2VzapQhk0jDD9QXNB7YnnHT4g';
const COST_SHEET_GID = '0';
const COST_SHEET_URL = `https://docs.google.com/spreadsheets/d/${COST_SHEET_ID}/export?format=csv&gid=${COST_SHEET_GID}`;
const CACHE_MS = 5 * 60_000;

let cache: { costs: Map<string, number>; updatedAt: string; expiresAt: number } | null = null;
let inFlight: Promise<{ costs: Map<string, number>; updatedAt: string }> | null = null;

function parseCsv(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') quoted = false;
      else value += character;
    } else if (character === '"') quoted = true;
    else if (character === ',') {
      row.push(value);
      value = '';
    } else if (character === '\n') {
      row.push(value.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      value = '';
    } else value += character;
  }
  if (value || row.length) {
    row.push(value.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows;
}

function parseCurrency(value: string) {
  const normalized = value.replace(/[^0-9,.-]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : 0;
}

async function fetchProductCosts() {
  const response = await fetch(COST_SHEET_URL, { headers: { accept: 'text/csv' } });
  if (!response.ok) throw new Error(`A planilha de custos respondeu com HTTP ${response.status}.`);
  const rows = parseCsv(await response.text());
  const headers = rows[0]?.map((header) => normalizeProductName(header)) || [];
  const productIndex = headers.indexOf('PRODUTO');
  const costIndex = headers.indexOf('CMV');
  if (productIndex < 0 || costIndex < 0) throw new Error('As colunas Produto e CMV não foram encontradas na planilha de custos.');

  const grouped = new Map<string, { total: number; count: number }>();
  for (const row of rows.slice(1)) {
    const product = normalizeProductName(row[productIndex] || '');
    const cost = parseCurrency(row[costIndex] || '');
    if (!product || cost <= 0) continue;
    const current = grouped.get(product) || { total: 0, count: 0 };
    current.total += cost;
    current.count += 1;
    grouped.set(product, current);
  }
  const costs = new Map([...grouped].map(([product, values]) => [product, values.total / values.count]));
  return { costs, updatedAt: new Date().toISOString() };
}

export async function getProductCosts() {
  if (cache && cache.expiresAt > Date.now()) return { costs: cache.costs, updatedAt: cache.updatedAt };
  if (!inFlight) {
    inFlight = fetchProductCosts().then((result) => {
      cache = { ...result, expiresAt: Date.now() + CACHE_MS };
      return result;
    }).finally(() => { inFlight = null; });
  }
  return inFlight;
}
