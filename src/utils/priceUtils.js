// Utilidades de precios para el comparador: formato CLP, tamaño del envase y precio por litro/kg.

const SIZE_RE = /(\d+(?:[.,]\d+)?)\s*(ml|cc|lts?|litros?|l|kgs?|kilos?|grs?|gramos?|g)\b/i;
const MULTIPACK_RE = /(\d+)\s*(?:x|un\.?\s*x|unidades\s*x)\s*(\d+(?:[.,]\d+)?)\s*(ml|cc|lts?|litros?|l|kgs?|kilos?|grs?|gramos?|g)\b/i;

const stripAccents = (text) => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** $1.290 */
export const formatCLP = (value) => {
  const n = Math.round(Number(value) || 0);
  return `$${n.toLocaleString('es-CL')}`;
};

const toBase = (amount, unit) => {
  const u = unit.toLowerCase();
  if (u.startsWith('l') || u.startsWith('kg') || u.startsWith('kilo')) return amount * 1000;
  return amount;
};

const kindOf = (unit) => {
  const u = unit.toLowerCase();
  return u === 'ml' || u === 'cc' || u.startsWith('l') ? 'volume' : 'weight';
};

/**
 * Detecta el tamaño del envase en un texto.
 * "Leche Entera 1 L" -> { base: 1000, kind: 'volume', label: '1 L' }
 * "Yogurt 6 x 125 g" -> { base: 750, kind: 'weight', label: '6 x 125 g' }
 */
export const parseSize = (text) => {
  const clean = stripAccents(text);
  const multi = clean.match(MULTIPACK_RE);
  if (multi) {
    const count = parseInt(multi[1], 10);
    const amount = parseFloat(multi[2].replace(',', '.'));
    if (count > 0 && count <= 48 && amount > 0) {
      return { base: count * toBase(amount, multi[3]), kind: kindOf(multi[3]), label: multi[0] };
    }
  }
  const single = clean.match(SIZE_RE);
  if (!single) return null;
  const amount = parseFloat(single[1].replace(',', '.'));
  if (!(amount > 0)) return null;
  return { base: toBase(amount, single[2]), kind: kindOf(single[2]), label: single[0] };
};

const UNIT_LABEL = (unit) => {
  const u = unit.toLowerCase();
  if (u === 'ml' || u === 'cc') return 'ml';
  if (u.startsWith('l')) return 'L';
  if (u.startsWith('kg') || u.startsWith('kilo')) return 'kg';
  return 'g';
};

/**
 * Tamaño normalizado y legible: "36g" -> "36 g", "1lt" -> "1 L", "6x125GR" -> "6 x 125 g".
 * Devuelve '' si el texto no trae un tamaño reconocible.
 */
export const formatSize = (text) => {
  const clean = stripAccents(String(text || ''));
  const multi = clean.match(MULTIPACK_RE);
  if (multi) return `${multi[1]} x ${multi[2].replace('.', ',')} ${UNIT_LABEL(multi[3])}`;
  const single = clean.match(SIZE_RE);
  if (!single || !(parseFloat(single[1].replace(',', '.')) > 0)) return '';
  return `${single[1].replace('.', ',')} ${UNIT_LABEL(single[2])}`;
};

/**
 * Agrega el tamaño al nombre si todavía no lo tiene.
 * nameWithSize("Stax Original", "36g") -> "Stax Original 36 g"
 * nameWithSize("Leche Colun 1 L", "1000 ml") -> "Leche Colun 1 L" (ya lo tenía)
 */
export const nameWithSize = (name, ...sizeSources) => {
  const base = String(name || '').trim();
  if (!base || parseSize(base)) return base;
  for (const src of sizeSources) {
    const size = formatSize(src);
    if (size) return `${base} ${size}`;
  }
  return base;
};

/**
 * Precio por litro o por kilo, para comparar envases de distinto tamaño.
 * Devuelve { value, label: '$1.290/L' } o null si no se puede calcular.
 */
export const unitPrice = (price, title) => {
  const size = parseSize(title);
  if (!size || !(price > 0)) return null;
  const value = (price / size.base) * 1000;
  return { value, label: `${formatCLP(value)}/${size.kind === 'volume' ? 'L' : 'kg'}`, kind: size.kind };
};

/** "hace 5 min", "hace 3 h", "hace 2 días" */
export const timeAgo = (date) => {
  if (!date) return '';
  const d = date?.toDate ? date.toDate() : new Date(date);
  const diff = Date.now() - d.getTime();
  if (isNaN(diff)) return '';
  const min = Math.round(diff / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const days = Math.round(h / 24);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
};

/** Código de barras EAN/UPC (8 a 14 dígitos) */
export const isBarcode = (text) => /^\d{8,14}$/.test(String(text || '').trim());
