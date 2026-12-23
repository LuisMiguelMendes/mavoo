/** Google Fonts approved for tenant themes. The allowlist prevents arbitrary CSS/URL injection. */
export const GOOGLE_FONTS = [
  'DM Sans',
  'Archivo',
  'Barlow',
  'Bebas Neue',
  'Bitter',
  'Cabin',
  'Cormorant Garamond',
  'Dancing Script',
  'Figtree',
  'Inter',
  'Josefin Sans',
  'Lato',
  'Lora',
  'Merriweather',
  'Montserrat',
  'Nunito Sans',
  'Open Sans',
  'Oswald',
  'Playfair Display',
  'Poppins',
  'Quicksand',
  'Roboto',
  'Rubik',
  'Sora',
  'Source Sans 3',
  'Space Grotesk',
  'Ubuntu',
  'Work Sans',
] as const;

export type GoogleFont = typeof GOOGLE_FONTS[number];

export function isGoogleFont(value: unknown): value is GoogleFont {
  return typeof value === 'string' && GOOGLE_FONTS.some((font) => font === value);
}

export function googleFontStylesheet(font: GoogleFont): string {
  const family = encodeURIComponent(font).replace(/%20/g, '+');
  // Requesting only the default face works for families with different weight sets;
  // browsers synthesize the heavier menu headings when a family has no bold face.
  return `https://fonts.googleapis.com/css2?family=${family}&display=swap`;
}
