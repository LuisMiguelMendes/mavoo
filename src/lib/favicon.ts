export const PLATFORM_FAVICON = '/brand/mavoo-icon.png';
export const PUBLIC_FALLBACK_FAVICON = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 64 64%22%3E%3Crect width=%2264%22 height=%2264%22 rx=%2216%22 fill=%22%23f4eee5%22/%3E%3Cpath d=%22M13 25h38l-4 23H17zM22 25a10 10 0 0 1 20 0%22 fill=%22none%22 stroke=%22%23211b17%22 stroke-width=%224%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22/%3E%3C/svg%3E';

export function setFavicon(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = href;
  const isSvg = href.startsWith('data:image/svg+xml') || new URL(href, window.location.href).pathname.endsWith('.svg');
  link.type = isSvg ? 'image/svg+xml' : new URL(href, window.location.href).pathname.endsWith('.webp') ? 'image/webp' : 'image/png';
  if (isSvg) link.sizes = 'any';
  else link.removeAttribute('sizes');
}
