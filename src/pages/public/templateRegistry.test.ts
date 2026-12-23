import { describe, expect, it } from 'vitest';
import { DEFAULT_CARD_STYLE, resolveTemplateKey, templateStyleClass, themeForTemplate } from './templateRegistry';
import { DEFAULT_THEME } from '../../lib/types';

describe('resolveTemplateKey', () => {
  it('selects a registered layout', () => {
    expect(resolveTemplateKey('pizzeria')).toBe('pizzeria');
  });

  it('falls back to the current public layout for missing or unknown keys', () => {
    expect(resolveTemplateKey(null)).toBe('classic');
    expect(resolveTemplateKey('retired-layout')).toBe('classic');
  });

  it('ignores visual fields the selected layout does not offer', () => {
    const result = themeForTemplate({ ...DEFAULT_THEME, text_color: '#ff0000', font: 'serif' }, 'bar');
    expect(result.text_color).toBe(DEFAULT_THEME.text_color);
    expect(result.font).toBe(DEFAULT_THEME.font);
  });

  it('maps only registered card options to layout classes', () => {
    expect(templateStyleClass('pizzeria', { card_style: 'grid' })).toBe('menu-cards-grid');
    expect(templateStyleClass('pizzeria', { card_style: 'unsafe' })).toBe('');
  });

  it('offers grid and list on every layout, keeping grid as the default', () => {
    expect(templateStyleClass('classic', null)).toBe('menu-cards-grid');
    expect(templateStyleClass('classic', { card_style: 'list' })).toBe('menu-cards-list');
    expect(templateStyleClass('premium', { card_style: 'list', show_featured: false })).toBe('menu-cards-list menu-hide-featured');
    expect(DEFAULT_CARD_STYLE.pizzeria).toBe('grid');
  });
});
