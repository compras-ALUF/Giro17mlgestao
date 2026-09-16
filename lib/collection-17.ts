const RAW_COLLECTION_17 = `
BOMBER MAZZA
CALÇA MAZZA
VESTIDO SERENA
SAIA SERENA
MINI VESTIDO SERENA
VESTIDO INTERESTELAR
CORSET PORTO
CALÇA PORTO
COLETE PORTO
COLETE PORTO UNIFORME
CINTO CARDUME
CHOKER TAMBAQUI
CAMISETA PORTO
BODY BRUMA
BLUSA PORTO
BLUSA MERIDIANO
CALÇA MERIDIANO
MACACÃO MERIDIANO
CAMISA MERIDIANO
VESTIDO CAIS
BLAZER CAIS
BLAZER CAIS UNIFORME
CALÇA CAIS
CALÇA CAIS UNIFORME
CAMISA CARAVELA
REGATA BRUMA
MINI VESTIDO MERIDIANO
TOP CECI BOUCLÉ
VESTIDO CECI BOUCLÉ
VESTIDO SOLARE
BODY CECI BOUCLÉ
MACACÃO BOUCLÉ
CALÇA BOUCLÉ
SUETER ALUF
VESTIDO O TEMPO ESPECIAL
BOMBER MAPA
CALÇA MAPA
CALÇA CAPELA
CALÇA ACROBATA
BLAZER SARDI
CALÇA SARDI
CORSET SARDI
BLUSA SARDI
VESTIDO PECCI
VESTIDO NAVEGANTE
CORSET NAVEGANTE
COLETE NAVEGANTE
CALÇA NAVEGANTE
BOMBER NAVEGANTE
CAMISA BRISA
VESTIDO CARAVELA
VESTIDO SARDI
CAMISA SOLARE
TOP SOLARE
SAIA SOLARE
VESTIDO FABULA
BODY SOLARE
BODY SOLARE UNIFORME
CAMISA ATLAS
SAIA ATLAS
CALÇA ÂNCORA
MACACÃO ÂNCORA
VESTIDO ÂNCORA
CHOKER BRISA
VESTIDO BRISA
BLUSA BRISA
SAIA BRISA
CORSET ORLA
CALÇA ORLA
VESTIDO MARÉ
VESTIDO ORLA
VESTIDO VICTORIA
SAIA ILHA
MINI VESTIDO ILHA
MINI VESTIDO ALTER SEM MAQUETE
MINI SAIA ILHA
BLUSA ÂNCORA
BLUSA ILHA
CALÇA ILHA
BLUSA SOLARE
BLUSA BALSA
BODY BALSA
VESTIDO BALSA
SAIA BALSA
LEGGING BALSA
VESTIDO PROA
BODY LEME
MINI VESTIDO MADRE
BLUSA NAUTICO
CORSET NAUTICO
CALÇA NAUTICO
VESTIDO NAUTICO
MINI VESTIDO LEME
BLUSA LEME
CALÇA LEME
VESTIDO LEME
BLAZER MADRE
CALÇA MADRE
BLUSA MADRE
SHORTS MADRE
VESTIDO MADRE
MINI VESTIDO MAGNOLIA
VESTIDO MAGNOLIA
BLUSA TAMBAQUI
CALÇA TAMBAQUI
BLUSA CARAVELA
`;

export function normalizeProductName(value: string) {
  return value
    .replace(/&#x20;|&nbsp;/gi, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/gi, ' ')
    .trim()
    .toUpperCase();
}

const COLLECTION_17_NAMES = RAW_COLLECTION_17.trim()
  .split('\n')
  .map((product) => product.trim())
  .filter(Boolean);

const COLLECTION_17_DISPLAY_NAMES = new Map(
  COLLECTION_17_NAMES.map((product) => [normalizeProductName(product), product]),
);

const PRODUCT_COLORS = [
  'OFF WHITE', 'OFF ALUF', 'ROSA SECO', 'P&B', 'MARINHO', 'TERRACOTA',
  'PISTACHE', 'VERMELHO', 'BRILHANTE', 'MILITAR', 'MARFIM', 'DOURADO',
  'INDIGO', 'PAPIRO', 'TABACO', 'ROYAL', 'PRATA', 'PRETO', 'CORAL',
  'VINHO', 'COBRE', 'MENTA', 'JEANS', 'CAQUI', 'AZUL', 'BEGE', 'CRU',
];

const NORMALIZED_COLORS = PRODUCT_COLORS
  .map((color) => ({ color, normalized: normalizeProductName(color) }))
  .sort((a, b) => b.normalized.length - a.normalized.length);

export const COLLECTION_17 = Array.from(COLLECTION_17_DISPLAY_NAMES.keys())
  .sort((a, b) => b.length - a.length);

function containsProductTokens(description: string, product: string) {
  const descriptionTokens = description.split(' ');
  const productTokens = product.split(' ');
  let descriptionIndex = 0;

  for (const token of productTokens) {
    const foundIndex = descriptionTokens.indexOf(token, descriptionIndex);
    if (foundIndex < 0) return false;
    descriptionIndex = foundIndex + 1;
  }

  return descriptionTokens[0] === productTokens[0];
}

export function collection17BaseProductName(description: string) {
  const normalized = normalizeProductName(description);
  const product = COLLECTION_17.find((candidate) =>
    containsProductTokens(normalized, candidate),
  );
  return product ? COLLECTION_17_DISPLAY_NAMES.get(product) || product : null;
}

export function collection17ProductIdentity(description: string) {
  const normalized = normalizeProductName(description);
  const normalizedProduct = COLLECTION_17.find((candidate) =>
    containsProductTokens(normalized, candidate),
  );
  if (!normalizedProduct) return null;

  const remainingTokens = normalized.split(' ');
  let searchFrom = 0;
  for (const token of normalizedProduct.split(' ')) {
    const tokenIndex = remainingTokens.indexOf(token, searchFrom);
    if (tokenIndex >= 0) {
      remainingTokens[tokenIndex] = '';
      searchFrom = tokenIndex + 1;
    }
  }
  const variantTokens = remainingTokens.filter(Boolean);
  while (/^(?:XGG|GG|PP|P|M|G|U|3[2468]|4[02468]|5[0246])$/.test(variantTokens.at(-1) || '')) {
    variantTokens.pop();
  }
  const remainder = variantTokens.join(' ');
  const color = NORMALIZED_COLORS.find(({ normalized: candidate }) =>
    remainder === candidate || remainder.includes(candidate),
  )?.color || 'Sem cor';

  return {
    product: COLLECTION_17_DISPLAY_NAMES.get(normalizedProduct) || normalizedProduct,
    color,
  };
}

export function isCollection17Product(description: string) {
  return collection17BaseProductName(description) !== null;
}
