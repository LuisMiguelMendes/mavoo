import { DEFAULT_THEME, type ThemeRow } from '../../lib/types';

export const TEMPLATE_KEYS = ['classic', 'bar', 'pizzeria', 'burger', 'premium'] as const;
export type TemplateKey = typeof TEMPLATE_KEYS[number];

export const TEMPLATE_CUSTOMIZATIONS = {
  classic: { colors: ['primary_color', 'background_color', 'text_color', 'accent_color'], font: true, radius: true, cardStyle: ['grid', 'list'], featured: false },
  bar: { colors: ['primary_color', 'background_color', 'accent_color'], font: false, radius: false, cardStyle: ['compact', 'standard'], featured: false },
  pizzeria: { colors: ['primary_color', 'background_color', 'text_color', 'accent_color'], font: true, radius: true, cardStyle: ['grid', 'list'], featured: false },
  burger: { colors: ['primary_color', 'background_color', 'accent_color'], font: true, radius: true, cardStyle: ['photo', 'compact'], featured: false },
  premium: { colors: ['primary_color', 'background_color', 'text_color', 'accent_color'], font: true, radius: true, cardStyle: ['grid', 'list'], featured: true },
} as const;

export function resolveTemplateKey(value: string | null | undefined): TemplateKey {
  return TEMPLATE_KEYS.find((key) => key === value) ?? 'classic';
}

/** Formato de card que cada layout usa quando o painel não escolheu nenhum (é o visual de hoje). */
export const DEFAULT_CARD_STYLE: Record<TemplateKey, string> = { classic: 'grid', bar: 'standard', pizzeria: 'grid', burger: 'photo', premium: 'grid' };

export function templateStyleClass(key: TemplateKey, options: Record<string, unknown> | null | undefined): string {
  const setting = TEMPLATE_CUSTOMIZATIONS[key];
  const value = options?.card_style ?? DEFAULT_CARD_STYLE[key];
  const classes: string[] = [];
  if (setting.cardStyle && typeof value === 'string' && (setting.cardStyle as readonly string[]).includes(value)) classes.push(`menu-cards-${value}`);
  if (key === 'premium' && options?.show_featured === false) classes.push('menu-hide-featured');
  return classes.join(' ');
}
export function themeForTemplate(theme: ThemeRow, key: TemplateKey): ThemeRow {
  const allowed = new Set<string>(TEMPLATE_CUSTOMIZATIONS[key].colors);
  return {
    ...theme,
    primary_color: allowed.has('primary_color') ? theme.primary_color : DEFAULT_THEME.primary_color,
    background_color: allowed.has('background_color') ? theme.background_color : DEFAULT_THEME.background_color,
    text_color: allowed.has('text_color') ? theme.text_color : DEFAULT_THEME.text_color,
    accent_color: allowed.has('accent_color') ? theme.accent_color : DEFAULT_THEME.accent_color,
    font: TEMPLATE_CUSTOMIZATIONS[key].font ? theme.font : DEFAULT_THEME.font,
    google_font: TEMPLATE_CUSTOMIZATIONS[key].font ? theme.google_font ?? null : null,
    radius: TEMPLATE_CUSTOMIZATIONS[key].radius ? theme.radius : DEFAULT_THEME.radius,
  };
}
