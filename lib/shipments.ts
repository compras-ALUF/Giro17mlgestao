import { normalizeProductName } from './collection-17';
import type { Shipment } from './turnover-types';

const SHEET_ID = '1dq2T-YeHtSAClJX9G8TTWK3TkFD_eZxPwNs3sol3ues';
// Aba "Produtos C17" da planilha Giro de Estoque.
const SHEET_GID = '1306514975';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${SHEET_GID}`;
const CACHE_MS = 5 * 60_000;

let cache: { shipments: Shipment[]; updatedAt: string; expiresAt: number } | null = null;
let inFlight: Promise<{ shipments: Shipment[]; updatedAt: string }> | null = null;

export function parseCsv(input: string) {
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

function parseDate(value: string) {
  const normalized = value.trim();
  const [day, month, year] = normalized.includes('/')
    ? normalized.split('/').map(Number)
    : normalized.split('-').reverse().map(Number);
  if (!day || !month || !year) return null;
  const result = new Date(year, month - 1, day);
  return Number.isNaN(result.getTime()) ? null : result;
}

async function fetchShipments() {
  const response = await fetch(SHEET_URL, { headers: { accept: 'text/csv' } });
  if (!response.ok) throw new Error(`A planilha de envios respondeu com HTTP ${response.status}.`);
  const rows = parseCsv(await response.text());
  const headers = rows[0]?.map((header) => normalizeProductName(header)) || [];
  const dateIndex = headers.indexOf('DATA DA ENTRADA DO PRODUTO');
  const productIndex = headers.indexOf('NOME DOS PRODUTOS') >= 0
    ? headers.indexOf('NOME DOS PRODUTOS')
    : headers.indexOf('PRODUTOS');
  const colorIndex = headers.indexOf('COR DOS PRODUTOS') >= 0
    ? headers.indexOf('COR DOS PRODUTOS')
    : headers.indexOf('COR');
  const quantityIndex = headers.indexOf('QUANTIDADE RECEBIDA DO PRODUTO') >= 0
    ? headers.indexOf('QUANTIDADE RECEBIDA DO PRODUTO')
    : headers.indexOf('QUANTIDADE RECEBIDA');
  if ([dateIndex, productIndex, colorIndex, quantityIndex].some((index) => index < 0)) {
    throw new Error('A aba Produtos C17 precisa conter as colunas Entrada, Nome dos produtos, Cor dos produtos, Data da entrada do produto e Quantidade recebida do produto.');
  }

  const shipments: Shipment[] = [];
  for (const row of rows.slice(1)) {
    const productName = (row[productIndex] || '').replace(/\s+/g, ' ').trim();
    const color = (row[colorIndex] || '').replace(/\s+/g, ' ').trim();
    const product = `${productName}${color ? ` ${color}` : ''}`.trim();
    const date = parseDate(row[dateIndex] || '');
    const quantity = Number(String(row[quantityIndex] || '').replace(',', '.')) || 0;
    if (!productName || !date || quantity <= 0) continue;
    // A aba C17 é consolidada, portanto a entrada é compartilhada como base
    // temporal para as vendas das lojas.
    shipments.push({ store: 'all', product, productKey: normalizeProductName(product), date, quantity });
  }
  return { shipments, updatedAt: new Date().toISOString() };
}

export async function getShipments() {
  if (cache && cache.expiresAt > Date.now()) return { shipments: cache.shipments, updatedAt: cache.updatedAt };
  if (!inFlight) {
    inFlight = fetchShipments().then((result) => {
      cache = { ...result, expiresAt: Date.now() + CACHE_MS };
      return result;
    }).finally(() => { inFlight = null; });
  }
  return inFlight;
}
