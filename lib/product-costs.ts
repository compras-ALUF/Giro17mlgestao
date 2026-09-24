import { normalizeProductName } from './collection-17';
import { getCollectionCatalog } from './collection-catalog';

const SHEET_ID = '1IY26JUvRDiRzQVObKY2VzapQhk0jDD9QXNB7YnnHT4g';
const SHEET_GID = '0';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${SHEET_GID}`;
const CACHE_MS = 5 * 60_000;

const PRODUCT_COST_ENTRIES: Array<[string, string, number]> = [
  ["BLAZER CAIS", "MILITAR", 387.49],
  ["BLAZER CAIS", "P&B", 270.77],
  ["BLAZER CAIS", "ROYAL", 408.26],
  ["BLAZER MADRE", "CAQUI", 448.27],
  ["BLAZER MADRE", "CRU", 441.07],
  ["BLAZER SARDI", "OFF ALUF", 446.56],
  ["BLAZER SARDI", "TERRACOTA", 419.06],
  ["BLUSA ÂNCORA", "BEGE", 190.52],
  ["BLUSA BALSA", "PAPIRO", 129.25],
  ["BLUSA BALSA", "VINHO", 136.12],
  ["BLUSA BRISA", "COBRE", 414.76],
  ["BLUSA BRISA", "MENTA", 423.12],
  ["BLUSA CARAVELA", "CRU", 167.35],
  ["BLUSA ILHA", "CRU", 399.09],
  ["BLUSA ILHA", "VINHO", 483.26],
  ["BLUSA LEME", "COBRE", 310.95],
  ["BLUSA LEME", "CRU", 314.09],
  ["BLUSA MADRE", "CRU", 275.22],
  ["BLUSA MERIDIANO", "MARFIM", 203.11],
  ["BLUSA MERIDIANO", "MILITAR", 141.52],
  ["BLUSA MERIDIANO", "ROYAL", 257],
  ["BLUSA NAUTICO", "CRU", 208.07],
  ["BLUSA PORTO", "CRU", 253.83],
  ["BLUSA SARDI", "OFF ALUF", 254.44],
  ["BLUSA SARDI", "TERRACOTA", 254.58],
  ["BLUSA SOLARE", "CRU", 213.55],
  ["BLUSA SOLARE", "VINHO", 286.88],
  ["BLUSA TAMBAQUI", "CRU", 345.04],
  ["BODY BALSA", "PAPIRO", 145.15],
  ["BODY BALSA", "VINHO", 138.12],
  ["BODY BRUMA", "CRU", 239.52],
  ["BODY BRUMA", "MARINHO", 239.52],
  ["BODY BRUMA", "MILITAR", 239.52],
  ["BODY CECI BOUCLÉ", "MARINHO", 162.26],
  ["BODY CECI BOUCLÉ", "PAPIRO", 162.26],
  ["BODY CECI BOUCLÉ", "PRETO", 162.26],
  ["BODY CECI BOUCLÉ", "TABACO", 162.26],
  ["BODY LEME", "COBRE", 116.16],
  ["BODY LEME", "CRU", 117.17],
  ["BODY SOLARE", "CORAL", 145.46],
  ["BODY SOLARE", "PISTACHE", 126.52],
  ["BODY SOLARE UNIFORME", "TABACO", 126.52],
  ["BOMBER MAPA", "CRU", 259.18],
  ["BOMBER MAPA", "INDIGO", 249.18],
  ["BOMBER MAPA", "TABACO", 271.18],
  ["BOMBER MAZZA", "OFF WHITE", 2001.68],
  ["BOMBER NAVEGANTE", "CRU", 574.04],
  ["BOMBER NAVEGANTE", "PRETO", 573.19],
  ["CALÇA ACROBATA", "COBRE", 170.67],
  ["CALÇA ACROBATA", "CRU", 150.67],
  ["CALÇA ACROBATA", "INDIGO", 150.67],
  ["CALÇA ACROBATA", "JEANS", 162.67],
  ["CALÇA ACROBATA", "TABACO", 170.67],
  ["CALÇA ÂNCORA", "COBRE", 200.2],
  ["CALÇA ÂNCORA", "INDIGO", 166.2],
  ["CALÇA BOUCLÉ", "MARINHO", 248.15],
  ["CALÇA BOUCLÉ", "PRETO", 248.15],
  ["CALÇA BOUCLÉ", "TABACO", 248.15],
  ["CALÇA CAIS", "MILITAR", 238.84],
  ["CALÇA CAIS", "P&B", 345.6],
  ["CALÇA CAIS", "ROYAL", 256.89],
  ["CALÇA CAIS UNIFORME", "P&B", 129.38],
  ["CALÇA CAPELA", "COBRE", 170.67],
  ["CALÇA CAPELA", "CRU", 152.67],
  ["CALÇA CAPELA", "INDIGO", 152.67],
  ["CALÇA CAPELA", "JEANS", 162.67],
  ["CALÇA CAPELA", "TABACO", 170.67],
  ["CALÇA ILHA", "CRU", 226.67],
  ["CALÇA ILHA", "VINHO", 260.88],
  ["CALÇA LEME", "COBRE", 416.69],
  ["CALÇA LEME", "CRU", 420.35],
  ["CALÇA MADRE", "CRU", 282.12],
  ["CALÇA MAPA", "CRU", 239.74],
  ["CALÇA MAPA", "INDIGO", 229.74],
  ["CALÇA MAPA", "TABACO", 249.74],
  ["CALÇA MAZZA", "OFF WHITE", 1472.52],
  ["CALÇA MERIDIANO", "MARFIM", 252.14],
  ["CALÇA MERIDIANO", "ROYAL", 323.99],
  ["CALÇA NAUTICO", "CRU", 244.13],
  ["CALÇA NAVEGANTE", "CRU", 191.31],
  ["CALÇA NAVEGANTE", "PRETO", 217.93],
  ["CALÇA ORLA", "COBRE", 158.64],
  ["CALÇA ORLA", "PRETO", 233.69],
  ["CALÇA ORLA", "VINHO", 185.38],
  ["CALÇA PORTO", "CRU", 149.76],
  ["CALÇA PORTO", "MARINHO", 147.51],
  ["CALÇA SARDI", "OFF ALUF", 285.4],
  ["CALÇA SARDI", "TERRACOTA", 270.57],
  ["CALÇA TAMBAQUI", "CRU", 259.65],
  ["CAMISA ATLAS", "CRU", 226.88],
  ["CAMISA ATLAS", "INDIGO", 216.88],
  ["CAMISA BRISA", "CRU", 489.75],
  ["CAMISA BRISA", "PRETO", 486.84],
  ["CAMISA CARAVELA", "MARINHO", 201.91],
  ["CAMISA CARAVELA", "TERRACOTA", 208.31],
  ["CAMISA MERIDIANO", "MARFIM", 154.73],
  ["CAMISA MERIDIANO", "MILITAR", 116.24],
  ["CAMISA MERIDIANO", "ROYAL", 188.95],
  ["CAMISA SOLARE", "CORAL", 217.44],
  ["CAMISA SOLARE", "OFF WHITE", 204.06],
  ["CAMISA SOLARE", "PISTACHE", 238.19],
  ["CAMISA SOLARE", "PRETO", 185.51],
  ["CAMISETA PORTO", "CRU", 111.81],
  ["CAMISETA PORTO", "MARINHO", 111.81],
  ["CHOKER BRISA", "COBRE", 134.83],
  ["CHOKER BRISA", "MENTA", 133.16],
  ["CHOKER BRISA", "PRATA", 191.4],
  ["CHOKER TAMBAQUI", "DOURADO", 134.4],
  ["CINTO CARDUME", "DOURADO", 385.73],
  ["COLETE NAVEGANTE", "CRU", 243.96],
  ["COLETE NAVEGANTE", "PRETO", 258.38],
  ["COLETE PORTO", "CRU", 225.52],
  ["COLETE PORTO", "MARINHO", 225.52],
  ["COLETE PORTO UNIFORME", "MARINHO", 192.1],
  ["CORSET NAUTICO", "CRU", 295.82],
  ["CORSET NAVEGANTE", "CRU", 237.04],
  ["CORSET NAVEGANTE", "PRETO", 245.98],
  ["CORSET ORLA", "PRETO", 345.32],
  ["CORSET ORLA", "VINHO", 304.63],
  ["CORSET PORTO", "CRU", 212.72],
  ["CORSET PORTO", "MARINHO", 192.48],
  ["CORSET SARDI", "OFF ALUF", 251.16],
  ["CORSET SARDI", "TERRACOTA", 251.21],
  ["LEGGING BALSA", "PAPIRO", 79.35],
  ["LEGGING BALSA", "VINHO", 77.15],
  ["MACACÃO ÂNCORA", "COBRE", 381.52],
  ["MACACÃO ÂNCORA", "CRU", 310.52],
  ["MACACÃO ÂNCORA", "INDIGO", 300.52],
  ["MACACÃO BOUCLÉ", "PAPIRO", 361.35],
  ["MACACÃO BOUCLÉ", "TABACO", 361.35],
  ["MACACÃO MERIDIANO", "MARFIM", 302.96],
  ["MACACÃO MERIDIANO", "ROYAL", 394.81],
  ["MINI SAIA ILHA", "CRU", 356.16],
  ["MINI SAIA ILHA", "VINHO", 419.29],
  ["MINI VESTIDO ALTER sem maquete", "VINHO", 206.34],
  ["MINI VESTIDO ILHA", "CRU", 430.02],
  ["MINI VESTIDO LEME", "COBRE", 418.64],
  ["MINI VESTIDO LEME", "CRU", 424.39],
  ["MINI VESTIDO MADRE", "CAQUI", 204.72],
  ["MINI VESTIDO MADRE", "CRU", 197.92],
  ["MINI VESTIDO MAGNOLIA", "DOURADO", 477.35],
  ["MINI VESTIDO MERIDIANO", "MARFIM", 249.95],
  ["MINI VESTIDO MERIDIANO", "MILITAR", 181.52],
  ["MINI VESTIDO MERIDIANO", "ROSA SECO", 181.52],
  ["MINI VESTIDO MERIDIANO", "ROYAL", 309.83],
  ["MINI VESTIDO SERENA", "BRILHANTE", 279.32],
  ["MINI VESTIDO SERENA", "CRU", 288.32],
  ["MINI VESTIDO SERENA", "MARINHO", 417.27],
  ["REGATA BRUMA", "COBRE", 254.52],
  ["REGATA BRUMA", "CRU", 254.52],
  ["REGATA BRUMA", "MILITAR", 254.52],
  ["SAIA ATLAS", "CRU", 217.2],
  ["SAIA ATLAS", "INDIGO", 210.2],
  ["SAIA BALSA", "PAPIRO", 230.89],
  ["SAIA BALSA", "VINHO", 223.86],
  ["SAIA BRISA", "COBRE", 367.56],
  ["SAIA BRISA", "MENTA", 389.67],
  ["SAIA ILHA", "CRU", 260.54],
  ["SAIA ILHA", "VINHO", 340.88],
  ["SAIA SERENA", "CRU", 429.09],
  ["SAIA SERENA", "MARINHO", 578.67],
  ["SAIA SOLARE", "CORAL", 336.72],
  ["SAIA SOLARE", "PISTACHE", 371.37],
  ["SAIA SOLARE", "PRETO", 270.71],
  ["SHORTS MADRE", "CAQUI", 169.89],
  ["SHORTS MADRE", "CRU", 164.29],
  ["SUETER ALUF", "AZUL", 241.52],
  ["SUETER ALUF", "PISTACHE", 241.52],
  ["SUÉTER ALUF", "TERRACOTA", 241.52],
  ["TOP CECI BOUCLÉ", "MARINHO", 124.26],
  ["TOP CECI BOUCLÉ", "PAPIRO", 137.31],
  ["TOP CECI BOUCLÉ", "TABACO", 137.31],
  ["TOP SOLARE", "CORAL", 238.64],
  ["TOP SOLARE", "P&B", 214.69],
  ["VESTIDO ÂNCORA", "COBRE", 381.52],
  ["VESTIDO ÂNCORA", "CRU", 300.52],
  ["VESTIDO ÂNCORA", "INDIGO", 310.52],
  ["VESTIDO BALSA", "PAPIRO", 327.84],
  ["VESTIDO BALSA", "VINHO", 304.2],
  ["VESTIDO BRISA", "COBRE", 1373.14],
  ["VESTIDO BRISA", "MENTA", 1408.6],
  ["VESTIDO CAIS", "MILITAR", 515.11],
  ["VESTIDO CAIS", "ROYAL", 545.82],
  ["VESTIDO CARAVELA", "CRU", 390.52],
  ["VESTIDO CARAVELA", "P&B", 390.52],
  ["VESTIDO CARAVELA", "PRETO", 390.52],
  ["VESTIDO CECI BOUCLÉ", "MARINHO", 226.31],
  ["VESTIDO CECI BOUCLÉ", "PAPIRO", 226.31],
  ["VESTIDO CECI BOUCLÉ", "PRETO", 226.31],
  ["VESTIDO CECI BOUCLÉ", "TABACO", 226.31],
  ["VESTIDO FABULA", "PAPIRO", 279.38],
  ["VESTIDO FABULA", "PRETO", 271.59],
  ["VESTIDO FABULA", "TABACO", 257.33],
  ["VESTIDO INTERESTELAR", "MARINHO", 780.94],
  ["VESTIDO INTERESTELAR", "MILITAR", 1187.81],
  ["VESTIDO INTERESTELAR", "PRETO", 1035.78],
  ["VESTIDO INTERESTELAR", "ROYAL", 1212.06],
  ["VESTIDO INTERESTELAR", "TABACO", 1436.96],
  ["VESTIDO LEME", "CRU", 318.8],
  ["VESTIDO MADRE", "CAQUI", 403.69],
  ["VESTIDO MADRE", "CRU", 402.49],
  ["VESTIDO MAGNOLIA", "DOURADO", 1315.93],
  ["VESTIDO MARÉ", "Brilhante", 243.32],
  ["VESTIDO MARÉ", "COBRE", 428.19],
  ["VESTIDO MARÉ", "DOURADO", 284.19],
  ["VESTIDO MARÉ", "MARINHO", 284.19],
  ["VESTIDO MARÉ", "PRATA", 427.79],
  ["VESTIDO NAUTICO", "CRU", 465.57],
  ["VESTIDO NAVEGANTE", "CRU", 334.19],
  ["VESTIDO NAVEGANTE", "PRETO", 380.77],
  ["VESTIDO O TEMPO ESPECIAL", "TERRACOTA", 692.77],
  ["VESTIDO ORLA", "PRETO", 662.13],
  ["VESTIDO ORLA", "VINHO", 623.12],
  ["VESTIDO PECCI", "TERRACOTA", 442.75],
  ["VESTIDO PROA", "CRU", 282.13],
  ["VESTIDO PROA", "VINHO", 317.65],
  ["VESTIDO SARDI", "PISTACHE", 718.92],
  ["VESTIDO SARDI", "ROYAL", 363.42],
  ["VESTIDO SARDI", "TERRACOTA", 718.92],
  ["VESTIDO SERENA", "BRILHANTE", 510.09],
  ["VESTIDO SERENA", "MARINHO", 731.88],
  ["VESTIDO SERENA", "PRATA", 944.21],
  ["VESTIDO SERENA", "VERMELHO", 510.09],
  ["VESTIDO SOLARE", "PISTACHE", 390.05],
  ["VESTIDO SOLARE", "PRETO", 301.67],
  ["VESTIDO VICTORIA", "VINHO", 302.95],
];

export function productCostKey(product: string, color: string) {
  return `${normalizeProductName(product)}|${normalizeProductName(color)}`;
}

export function resolveProductCost(costs: Map<string, number>, product: string, color: string) {
  const exactCost = costs.get(productCostKey(product, color));
  if (exactCost != null) return exactCost;

  const productPrefix = `${normalizeProductName(product)}|`;
  const productCosts = [...costs.entries()].filter(([key]) => key.startsWith(productPrefix));
  return productCosts.length === 1 ? productCosts[0][1] : undefined;
}

const FALLBACK_PRODUCT_COSTS = new Map(
  PRODUCT_COST_ENTRIES.map(([product, color, cost]) => [productCostKey(product, color), cost]),
);

type ProductCostsResult = { costs: Map<string, number>; updatedAt: string };

let cache: (ProductCostsResult & { expiresAt: number }) | null = null;
let inFlight: Promise<ProductCostsResult> | null = null;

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

function parseBrazilianCurrency(value: string) {
  const normalized = value.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchProductCosts(): Promise<ProductCostsResult> {
  const response = await fetch(SHEET_URL, { headers: { accept: 'text/csv' } });
  if (!response.ok) throw new Error(`A planilha de CMV respondeu com HTTP ${response.status}.`);
  const rows = parseCsv(await response.text());
  const headers = rows[0]?.map((header) => normalizeProductName(header)) || [];
  const productIndex = headers.indexOf('PRODUTO');
  const colorIndex = headers.indexOf('COR');
  const costIndex = headers.indexOf('CMV');
  if ([productIndex, colorIndex, costIndex].some((index) => index < 0)) {
    throw new Error('As colunas Produto, Cor e CMV não foram encontradas na planilha de custos.');
  }

  const costs = new Map<string, number>();
  for (const row of rows.slice(1)) {
    const product = (row[productIndex] || '').trim();
    const color = (row[colorIndex] || '').trim();
    const cost = parseBrazilianCurrency(row[costIndex] || '');
    if (!product || !color || cost == null) continue;
    costs.set(productCostKey(product, color), cost);
  }
  if (!costs.size) throw new Error('Nenhum CMV válido foi encontrado na planilha de custos.');
  return { costs, updatedAt: new Date().toISOString() };
}

export async function getProductCosts(): Promise<ProductCostsResult> {
  if (cache && cache.expiresAt > Date.now()) return { costs: cache.costs, updatedAt: cache.updatedAt };
  if (!inFlight) {
    inFlight = Promise.all([
      fetchProductCosts().catch(() => ({ costs: new Map(FALLBACK_PRODUCT_COSTS), updatedAt: new Date().toISOString() })),
      getCollectionCatalog(),
    ])
      .then(([result, catalog]) => {
        // Keep every existing CMV. Fill only absent product/color pairs whose
        // costs do not conflict between collection tabs.
        const costs = new Map(result.costs);
        for (const [key, cost] of catalog.unambiguousCosts) {
          if (!costs.has(key)) costs.set(key, cost);
        }
        result = { ...result, costs };
        cache = { ...result, expiresAt: Date.now() + CACHE_MS };
        return result;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}
