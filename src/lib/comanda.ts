import type { ComandaLine, PublicOption, PublicProduct } from './types';

export const MAX_QTY = 99;

export const MAX_NOTE = 140;

/** Variação com preço 0 = "sem preço": só escolhe o sabor/ponto e mantém o preço do produto. */
export const variationHasPrice = (v: Pick<PublicOption, 'price_cents'>): boolean => v.price_cents > 0;

/** Preço unitário: variação COM preço substitui o preço base (promo ignorada); sem preço mantém o do produto; adicionais somam. */
export function unitPrice(p: Pick<PublicProduct, 'price_cents' | 'promo_price_cents'>, variation: PublicOption | null, addons: PublicOption[]): number {
  const base = variation && variationHasPrice(variation) ? variation.price_cents : p.promo_price_cents ?? p.price_cents;
  return base + addons.reduce((s, a) => s + a.price_cents, 0);
}

export const cleanNote = (note: string | null | undefined): string => (note ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE);

export function lineKey(productId: string, variationId: string | null, addonIds: string[], note = ''): string {
  return [productId, variationId ?? '-', [...addonIds].sort().join(','), cleanNote(note).toLowerCase()].join('|');
}

export function buildLine(p: PublicProduct, variation: PublicOption | null, addons: PublicOption[], qty = 1, note = ''): ComandaLine {
  const n = cleanNote(note);
  return {
    key: lineKey(p.id, variation?.id ?? null, addons.map((a) => a.id), n),
    productId: p.id,
    name: p.name,
    variation: variation ? { id: variation.id, name: variation.name } : null,
    addons: addons.map((a) => ({ id: a.id, name: a.name, price_cents: a.price_cents })),
    unitCents: unitPrice(p, variation, addons),
    qty: Math.min(Math.max(1, Math.floor(qty)), MAX_QTY),
    ...(n ? { note: n } : {}),
  };
}

/** Soma a quantidade se a mesma combinação (produto + variação + adicionais + observação) já existir. */
export function addLine(lines: ComandaLine[], line: ComandaLine): ComandaLine[] {
  const i = lines.findIndex((l) => l.key === line.key);
  if (i === -1) return [...lines, line];
  const next = [...lines];
  next[i] = { ...next[i], qty: Math.min(next[i].qty + line.qty, MAX_QTY) };
  return next;
}

export const removeLine = (lines: ComandaLine[], key: string): ComandaLine[] => lines.filter((l) => l.key !== key);

export function setQty(lines: ComandaLine[], key: string, qty: number): ComandaLine[] {
  if (!Number.isFinite(qty) || qty <= 0) return removeLine(lines, key);
  return lines.map((l) => (l.key === key ? { ...l, qty: Math.min(Math.floor(qty), MAX_QTY) } : l));
}

export const subtotal = (lines: ComandaLine[]): number => lines.reduce((s, l) => s + l.unitCents * l.qty, 0);
/** Comanda informativa: sem taxas, o total é igual ao subtotal. */
export const total = subtotal;
export const totalItems = (lines: ComandaLine[]): number => lines.reduce((s, l) => s + l.qty, 0);

/** Lê do localStorage validando o formato (o conteúdo é só informativo, mas nunca confiamos nele). */
export function parseStored(raw: string | null): ComandaLine[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(
      (l): l is ComandaLine =>
        l && typeof l.key === 'string' && typeof l.productId === 'string' && typeof l.name === 'string' &&
        Number.isFinite(l.unitCents) && l.unitCents >= 0 && Number.isInteger(l.qty) && l.qty > 0 && l.qty <= MAX_QTY &&
        Array.isArray(l.addons) && (l.note === undefined || typeof l.note === 'string'),
    );
  } catch {
    return [];
  }
}
