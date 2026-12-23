export type TenantMode =
  | { kind: 'platform' }
  | { kind: 'slug'; slug: string }
  | { kind: 'domain'; host: string };

const RESERVED = ['www', 'app', 'admin', 'api'];

/**
 * Identifica o restaurante pelo domínio acessado.
 * - domínio raiz da plataforma / localhost / *.vercel.app → plataforma
 * - {slug}.{plataforma} ou {slug}.localhost → restaurante pelo slug (legado/dev)
 * - qualquer outro host → domínio próprio (resolvido via restaurant_domains)
 */
export function detectTenant(hostname: string, platformDomain: string): TenantMode {
  const host = hostname.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.endsWith('.vercel.app')) {
    return { kind: 'platform' };
  }
  if (host.endsWith('.localhost')) {
    const sub = host.slice(0, -'.localhost'.length);
    return sub && !sub.includes('.') && !RESERVED.includes(sub) ? { kind: 'slug', slug: sub } : { kind: 'platform' };
  }
  if (platformDomain) {
    const root = platformDomain.toLowerCase();
    if (host === root || host === `www.${root}`) return { kind: 'platform' };
    if (host.endsWith(`.${root}`)) {
      const sub = host.slice(0, -(root.length + 1));
      if (!sub.includes('.') && !RESERVED.includes(sub)) return { kind: 'slug', slug: sub };
      if (sub === 'www' || sub === 'app' || sub === 'admin') return { kind: 'platform' };
    }
  }
  return { kind: 'domain', host };
}

export interface DomainLike { domain: string; status: string; is_primary: boolean }

/** URL pública base do restaurante e gerador de URL por token (QR/NFC). */
export function buildUrls(o: { slug: string; domains: DomainLike[]; platformDomain: string; origin: string }) {
  const platformHost = o.platformDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split(/[/?#]/, 1)[0]
    .replace(/^\.+|\.+$/g, '');
  const active = o.domains.filter((d) => {
    if (d.status !== 'active') return false;
    const host = d.domain.toLowerCase().replace(/\.$/, '');
    // Registros antigos como restaurante.mavoobr.vercel.app não são
    // domínios próprios: o endereço canônico da plataforma usa /r/:slug.
    return !platformHost || !(host === platformHost || host.endsWith(`.${platformHost}`));
  });
  const primary = active.find((d) => d.is_primary) ?? active[0];
  let home: string;
  if (primary) home = `https://${primary.domain}`;
  else if (platformHost && platformHost !== 'localhost' && !platformHost.endsWith('.localhost')) home = `https://${platformHost}/r/${o.slug}`;
  else home = `${o.origin.replace(/\/$/, '')}/r/${o.slug}`;
  return { home, tokenUrl: (token: string, src?: 'qr' | 'nfc') => `${home}/t/${token}${src ? `?src=${src}` : ''}` };
}
