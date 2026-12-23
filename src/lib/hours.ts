export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export interface Interval { open: string; close: string }
export type OpeningHours = Partial<Record<DayKey, Interval[]>>;

export const DAYS: { key: DayKey; label: string; short: string }[] = [
  { key: 'mon', label: 'Segunda-feira', short: 'Seg' },
  { key: 'tue', label: 'Terça-feira', short: 'Ter' },
  { key: 'wed', label: 'Quarta-feira', short: 'Qua' },
  { key: 'thu', label: 'Quinta-feira', short: 'Qui' },
  { key: 'fri', label: 'Sexta-feira', short: 'Sex' },
  { key: 'sat', label: 'Sábado', short: 'Sáb' },
  { key: 'sun', label: 'Domingo', short: 'Dom' },
];

const WEEKDAY: Record<string, DayKey> = { Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat', Sun: 'sun' };
const ORDER: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const toMinutes = (hhmm: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
};

export const isValidTime = (hhmm: string): boolean => {
  const n = toMinutes(hhmm);
  return Number.isFinite(n) && n >= 0 && n < 24 * 60 && Number(hhmm.split(':')[1]) < 60;
};

/** Dia da semana e minutos desde 00:00 no fuso informado. */
export function nowInZone(date: Date, timeZone: string): { day: DayKey; minutes: number } {
  const build = (tz?: string) =>
    new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  let parts: Intl.DateTimeFormatPart[];
  try { parts = build(timeZone); } catch { parts = build(undefined); }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0';
  return { day: WEEKDAY[get('weekday')] ?? 'mon', minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}

export function hasAnyHours(h: OpeningHours | null | undefined): boolean {
  return !!h && ORDER.some((d) => (h[d]?.length ?? 0) > 0);
}

/** Aberto agora? Considera horários que viram a madrugada (ex.: 18:00–02:00). */
export function isOpenNow(h: OpeningHours | null | undefined, timeZone: string, date: Date = new Date()): { hasHours: boolean; open: boolean } {
  if (!hasAnyHours(h)) return { hasHours: false, open: false };
  const { day, minutes } = nowInZone(date, timeZone);
  const prev = ORDER[(ORDER.indexOf(day) + 6) % 7];
  for (const iv of h![day] ?? []) {
    const o = toMinutes(iv.open), c = toMinutes(iv.close);
    if (!Number.isFinite(o) || !Number.isFinite(c)) continue;
    if (o < c ? minutes >= o && minutes < c : minutes >= o) return { hasHours: true, open: true };
  }
  for (const iv of h![prev] ?? []) {
    const o = toMinutes(iv.open), c = toMinutes(iv.close);
    if (!Number.isFinite(o) || !Number.isFinite(c)) continue;
    if (c < o && minutes < c) return { hasHours: true, open: true };
  }
  return { hasHours: true, open: false };
}

/** Texto curto com o horário de hoje, ex.: "Hoje: 11:00–23:00". */
export function todayLabel(h: OpeningHours | null | undefined, timeZone: string, date: Date = new Date()): string | null {
  if (!hasAnyHours(h)) return null;
  const { day } = nowInZone(date, timeZone);
  const ivs = h![day] ?? [];
  return ivs.length ? `Hoje: ${ivs.map((i) => `${i.open}–${i.close}`).join(' · ')}` : 'Fechado hoje';
}

/** Mantém apenas intervalos válidos antes de salvar. */
export function sanitizeHours(h: OpeningHours): OpeningHours {
  const out: OpeningHours = {};
  for (const d of ORDER) {
    const ivs = (h[d] ?? []).filter((i) => isValidTime(i.open) && isValidTime(i.close) && i.open !== i.close);
    if (ivs.length) out[d] = ivs;
  }
  return out;
}
