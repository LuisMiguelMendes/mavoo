import type { CSSProperties, ReactNode } from 'react';
import { DEFAULT_THEME, type ThemeRow } from '../../lib/types';
import { contrastOn, isHex } from '../../lib/utils';
import { cn } from '../../lib/utils';
import { isGoogleFont } from '../../lib/google-fonts';

const RADIUS = { sm: '6px', md: '10px', lg: '16px', xl: '24px' } as const;

/** Variáveis CSS do tema do restaurante. Valores são validados (hex) para impedir injeção de CSS. */
export function themeVars(theme: ThemeRow | null | undefined): CSSProperties {
  const t = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const pick = (v: string, d: string) => (isHex(v) ? v : d);
  const primary = pick(t.primary_color, DEFAULT_THEME.primary_color);
  const googleFont = isGoogleFont(t.google_font) ? t.google_font : null;
  return {
    '--c-primary': primary,
    '--c-on-primary': contrastOn(primary),
    '--c-bg': pick(t.background_color, DEFAULT_THEME.background_color),
    '--c-text': pick(t.text_color, DEFAULT_THEME.text_color),
    '--c-accent': pick(t.accent_color, DEFAULT_THEME.accent_color),
    '--r': RADIUS[t.radius] ?? RADIUS.lg,
    '--font-google': googleFont ? `"${googleFont}"` : 'inherit',
  } as CSSProperties;
}

export function ThemeScope({ theme, className, style, children }: { theme: ThemeRow | null | undefined; className?: string; style?: CSSProperties; children: ReactNode }) {
  const font = isGoogleFont(theme?.google_font) ? '' : theme?.font === 'serif' ? 'font-serif' : theme?.font === 'mono' ? 'font-mono' : '';
  return <div className={cn('tenant', font, className)} style={{ ...themeVars(theme), ...style }}>{children}</div>;
}
