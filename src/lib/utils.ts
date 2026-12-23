export const cn = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42)
    .replace(/-+$/g, '');
}

export const isValidSlug = (s: string) => /^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$/.test(s);

export function formatMoney(cents: number, currency = 'BRL'): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(cents / 100);
}

/** "12,50" → 1250 · "1.250,00" → 125000 · "abc" → null */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/[R$\s]/g, '');
  if (!s) return null;
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^\d+(\.\d+)?$/.test(norm)) return null;
  const n = Number(norm);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null;
  return Math.round(n * 100);
}

export const centsToInput = (cents: number | null | undefined): string =>
  cents == null ? '' : (cents / 100).toFixed(2).replace('.', ',');

export const isHex = (c: string) => /^#[0-9a-f]{6}$/i.test(c);

/** Cor de texto legível (preto/branco) sobre o fundo informado. */
export function contrastOn(hex: string): '#000000' | '#ffffff' {
  if (!isHex(hex)) return '#ffffff';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.4 ? '#000000' : '#ffffff';
}

/** Aceita apenas http(s) — bloqueia javascript:, data: etc. (XSS). */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const x = new URL(u.trim());
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : null;
  } catch {
    return null;
  }
}

/** Normaliza telefone para dígitos com DDI (assume Brasil se vier com 10–11 dígitos). */
export function normalizeWhatsapp(input: string): string | null {
  const d = input.replace(/\D/g, '');
  if (!d) return null;
  const full = d.length <= 11 ? `55${d}` : d;
  return full.length >= 10 && full.length <= 15 ? full : null;
}

export const whatsappUrl = (digits: string, text?: string) =>
  `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function validateImage(f: { type: string; size: number }): { ok: true } | { ok: false; error: string } {
  if (!IMAGE_TYPES.includes(f.type)) return { ok: false, error: 'Formato inválido. Use JPG, PNG ou WebP.' };
  if (f.size > MAX_IMAGE_BYTES) return { ok: false, error: 'Imagem muito grande (máximo 5 MB).' };
  if (f.size === 0) return { ok: false, error: 'Arquivo vazio.' };
  return { ok: true };
}

export const extFromType = (t: string) => (t === 'image/png' ? 'png' : t === 'image/webp' ? 'webp' : 'jpg');

export const isValidDomain = (d: string) => /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d);

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Move o item uma posição (dir = -1 sobe, +1 desce) e devolve a nova ordem de ids. */
export function moveId(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

