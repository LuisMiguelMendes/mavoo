import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DEFAULT_THEME, type ThemeRow } from '../../lib/types';
import { contrastOn, isHex } from '../../lib/utils';
import { themeVars } from './theme';
import { googleFontStylesheet, isGoogleFont } from '../../lib/google-fonts';
import './nfc.css';

/* ───────── Ícones (mesmo traço do TemplateRestaurante) ───────── */
const P = (d: ReactNode, cls = '') => <svg className={`n-i ${cls}`} viewBox="0 0 24 24" aria-hidden="true">{d}</svg>;
export const I = {
  arrow: P(<path d="M5 12h14M13 6l6 6-6 6" />),
  back: P(<path d="M19 12H5M11 6l-6 6 6 6" />),
  star: P(<path d="M12 3.5l2.7 5.5 6 .9-4.4 4.2 1 6L12 17.3 6.7 20.1l1-6L3.3 9.9l6-.9z" />),
  wifi: P(<><path d="M2.5 9a15 15 0 0 1 19 0M5.5 12.5a10 10 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0" /><circle cx="12" cy="19.5" r=".8" /></>),
  chat: P(<path d="M4 5h16v11H9l-5 4z" />),
  check: P(<path d="m5 12 4 4L19 6" />),
  ig: P(<><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".6" /></>),
  wa: P(<><path d="M4 20l1.3-4.2A8 8 0 1 1 8.3 18.8z" /><path d="M9 9c0 3 3 6 6 6l1-1.8-2-1-1 .8c-1-.4-1.8-1.2-2.2-2.2l.8-1-1-2z" /></>),
  grid: P(<><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>),
  list: P(<path d="M4 6h16M4 12h16M4 18h16" />),
  search: P(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>),
  bag: P(<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2" />),
  plus: P(<path d="M12 5v14M5 12h14" />),
  minus: P(<path d="M5 12h14" />),
  trash: P(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />),
  close: P(<path d="M6 6l12 12M18 6 6 18" />),
  pin: P(<><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.800 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>),
  link: P(<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />),
  globe: P(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  play: P(<><rect x="3" y="6" width="18" height="12" rx="4" /><path d="M10.500 9.500v5l4-2.500z" /></>),
  note: P(<path d="M10 17V5l9-2v12M10 17a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM19 15a3 3 0 1 1-3-3 3 3 0 0 1 3 3z" />),
  fb: P(<path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8z" />),
  copy: P(<><rect x="9" y="9" width="11" height="11" rx="3" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>),
  info: P(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>),
  ratings: [
    P(<><circle cx="12" cy="12" r="9" /><path d="M8 9l2 1m6-1-2 1M8 16l2-1m6 1-2-1" /></>),
    P(<><circle cx="12" cy="12" r="9" /><path d="M8 9l2 1m6-1-2 1M8 16h8" /></>),
    P(<><circle cx="12" cy="12" r="9" /><path d="M8 9h.01M16 9h.01M8 16h8" /></>),
    P(<><circle cx="12" cy="12" r="9" /><path d="M8 9l2 1m6-1-2 1M8 15c2 3 6 3 8 0" /></>),
    P(<><circle cx="12" cy="12" r="9" /><path d="M8 9l2 1m6-1-2 1M8 14c2 4 6 4 8 0" /><path d="M4 4l2 2m14-2-2 2" /></>),
  ],
};

/** Ícone por tipo de link cadastrado no painel. */
export const KIND_ICON: Record<string, ReactNode> = {
  instagram: I.ig, whatsapp: I.wa, maps: I.pin, google_review: I.star, website: I.globe, youtube: I.play, tiktok: I.note, facebook: I.fb, custom: I.link,
};

export const buzz = (ms: number | number[] = 10) => { try { navigator.vibrate?.(ms); } catch { /* sem vibração */ } };

/* ───────── Cor: contraste e derivados do tema do restaurante ───────── */
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex: string) => { const [r, g, b] = rgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (a: string, b: string, t: number) => {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  const h = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${h(r1, r2)}${h(g1, g2)}${h(b1, b2)}`;
};

/** Cores finais do layout: garante texto legível sobre o fundo e destaque legível sobre o fundo. */
export function nfcPalette(theme: ThemeRow | null | undefined) {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const pick = (v: string, d: string) => (isHex(v) ? v : d);
  const bg = pick(t.background_color, DEFAULT_THEME.background_color);
  const dark = lum(bg) < 0.3;
  const text = pick(t.text_color, DEFAULT_THEME.text_color);
  const ink = contrast(text, bg) >= 4.5 ? text : dark ? '#f5efe6' : '#1b1712';
  const primary = pick(t.primary_color, DEFAULT_THEME.primary_color);
  const onPrimary = contrastOn(primary) === '#000000' ? '#17100a' : '#ffffff';
  const accent = pick(t.accent_color, DEFAULT_THEME.accent_color);
  let hi = accent;
  for (let k = 1; contrast(hi, bg) < 3 && k <= 10; k++) hi = mix(accent, ink, k / 10);
  return { bg, ink, primary, onPrimary, hi, dark, lowCta: contrast(primary, bg) < 1.6 };
}

/** Casca visual de todas as telas públicas: variáveis do tema + fundo, grão e fonte do estilo. */
export function NfcScope({ theme, className = '', page = true, style, children }: { theme: ThemeRow | null | undefined; className?: string; page?: boolean; style?: CSSProperties; children: ReactNode }) {
  const pal = useMemo(() => nfcPalette(theme), [theme]);
  const googleFont = isGoogleFont(theme?.google_font) ? theme.google_font : null;
  useEffect(() => {
    if (!googleFont) return;
    const href = googleFontStylesheet(googleFont);
    const existing = document.head.querySelector<HTMLLinkElement>(`link[data-google-font="${googleFont}"]`);
    if (existing) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.googleFont = googleFont;
    document.head.appendChild(link);
    return () => { link.remove(); };
  }, [googleFont]);
  const vars = {
    ...themeVars(theme),
    '--bg': pal.bg, '--ink': pal.ink, '--accent': pal.primary, '--accent-ink': pal.onPrimary, '--hi': pal.hi,
    '--edge': pal.lowCta ? '1px' : '0px',
    colorScheme: pal.dark ? 'dark' : 'light',
    '--font-google': googleFont ? `"${googleFont}"` : 'inherit',
    ...style,
  } as CSSProperties;
  useEffect(() => {
    if (!page) return;
    const { body } = document, root = document.documentElement;
    const prev = { b: body.style.backgroundColor, r: root.style.backgroundColor };
    body.style.backgroundColor = pal.bg; root.style.backgroundColor = pal.bg;
    const meta = document.querySelector('meta[name="theme-color"]');
    const prevMeta = meta?.getAttribute('content') ?? null;
    meta?.setAttribute('content', pal.bg);
    return () => {
      body.style.backgroundColor = prev.b; root.style.backgroundColor = prev.r;
      if (meta && prevMeta !== null) meta.setAttribute('content', prevMeta);
    };
  }, [pal.bg, page]);
  return <div className={`nfc ${page ? 'n-page' : ''} ${className}`} data-font={googleFont ? 'google' : theme?.font ?? 'system'} style={vars}>{children}</div>;
}

/* ───────── Toast ───────── */
export function useToast() {
  const [msg, setMsg] = useState('');
  const [on, setOn] = useState(false);
  const timer = useRef<number>();
  const toast = useCallback((m: string) => {
    setMsg(m); setOn(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOn(false), 1900);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { toast, node: (extraClass = '') => <div className={`n-toast ${on ? 'on' : ''} ${extraClass}`} role="status" aria-live="polite">{msg}</div> };
}

/** Status "Aberto agora / Fechado agora" no estilo do template (pílula com ponto pulsante). */
export function StatusPill({ hasHours, open, className = '' }: { hasHours: boolean; open: boolean; className?: string }) {
  if (!hasHours) return null;
  return <span className={`n-status ${open ? 'on' : ''} ${className}`}><i aria-hidden /><span>{open ? 'Aberto agora' : 'Fechado agora'}</span></span>;
}

/** Foto do produto: placeholder com a inicial por baixo; a foto real faz fade por cima ao carregar. */
export function Photo({ src, name }: { src: string | null; name: string }) {
  const [ok, setOk] = useState(false);
  const [broken, setBroken] = useState(false);
  return (
    <div className="n-ph">
      <span aria-hidden>{name.trim().slice(0, 1).toUpperCase()}</span>
      {src && !broken && <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={ok ? 'ok' : ''} onLoad={() => setOk(true)} onError={() => setBroken(true)} />}
    </div>
  );
}
