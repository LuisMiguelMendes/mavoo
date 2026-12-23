import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { isOpenNow, todayLabel } from '../../lib/hours';
import { safeUrl, whatsappUrl } from '../../lib/utils';
import { LINK_KINDS, type PublicData } from '../../lib/types';
import { QrImage } from '../../components/QrImage';
import { Sheet } from '../../components/Sheet';
import { wifiQrString } from '../../lib/wifi';
import { FeedbackForm } from './FeedbackCard';
import { I, KIND_ICON, NfcScope, StatusPill, buzz, useToast } from './nfcKit';

type View = 'wifi' | 'feedback';
type Row = { key: string; icon: ReactNode; title: string; sub: string; href?: string; act?: View };
const TITLES: Record<View, string> = { wifi: 'Wi-Fi da casa', feedback: 'Como foi por aqui?' };

/**
 * Tela inicial (estilo Linktree) de todos os layouts: cardápio em destaque, avaliação no Google,
 * Wi-Fi, feedback, localização, links extras e atalhos de Instagram e WhatsApp.
 */
export function PublicLinkHub({ data, token, onOpenMenu }: { data: PublicData; token?: string | null; onOpenMenu(): void }) {
  const { restaurant, settings, theme, features, links, wifi, table, categories, products } = data;
  const timezone = settings?.timezone ?? 'America/Sao_Paulo';
  const now = useMemo(() => new Date(), []);
  const status = useMemo(() => isOpenNow(settings?.opening_hours, timezone, now), [settings, timezone, now]);
  const hours = useMemo(() => todayLabel(settings?.opening_hours, timezone, now), [settings, timezone, now]);
  const externalMenuUrl = settings?.menu_source === 'external' ? safeUrl(settings.external_menu_url) : null;
  const menuOn = settings?.menu_source !== 'external' && features.menu === true && (products.length > 0 || categories.length > 0);
  const feedbackOn = features.feedback === true;
  const logo = safeUrl(restaurant.logo_url);
  const cover = safeUrl(restaurant.cover_url);
  const { toast, node: toastNode } = useToast();

  const [view, setView] = useState<View | null>(null);
  const [last, setLast] = useState<View | null>(null);
  useEffect(() => { if (view) setLast(view); }, [view]);
  const open = (v: View) => { buzz(8); setView(v); };

  // ── origem de cada atalho (configurações têm prioridade; links cadastrados completam) ──
  const reviewLink = links.find((l) => l.kind === 'google_review');
  const reviewUrl = safeUrl(settings?.google_review_url) ?? safeUrl(reviewLink?.url);
  const mapsLink = links.find((l) => l.kind === 'maps');
  const mapsUrl = safeUrl(settings?.maps_url) ?? safeUrl(mapsLink?.url);
  const instaLink = links.find((l) => l.kind === 'instagram' && safeUrl(l.url));
  const waLink = links.find((l) => l.kind === 'whatsapp' && safeUrl(l.url));
  const waText = `Olá! Vim pelo cardápio digital${table ? ` da ${table.label}` : ''}.`;
  const waUrl = settings?.whatsapp ? whatsappUrl(settings.whatsapp, waText) : safeUrl(waLink?.url);
  const usedLinks = new Set([instaLink?.id, !settings?.whatsapp ? waLink?.id : undefined]);
  const extra = links.filter((l) => {
    const href = safeUrl(l.url);
    return href && !usedLinks.has(l.id) && href !== reviewUrl && href !== mapsUrl;
  });

  const rows: Row[] = [];
  if (reviewUrl) rows.push({ key: 'google', icon: I.star, title: 'Avaliar no Google', sub: 'Leva menos de um minuto', href: reviewUrl });
  if (wifi) rows.push({ key: 'wifi', icon: I.wifi, title: 'Wi-Fi da casa', sub: 'Toque para ver a senha', act: 'wifi' });
  if (feedbackOn) rows.push({ key: 'feedback', icon: I.chat, title: 'Fale com a gente', sub: 'Elogio, crítica ou sugestão', act: 'feedback' });
  if (mapsUrl) rows.push({ key: 'maps', icon: I.pin, title: 'Como chegar', sub: settings?.address || 'Ver localização no mapa', href: mapsUrl });
  extra.forEach((l) => rows.push({
    key: l.id, icon: KIND_ICON[l.kind] ?? I.link, title: l.label,
    sub: LINK_KINDS.find((k) => k.key === l.kind)?.label ?? 'Link', href: safeUrl(l.url)!,
  }));

  const instaUrl = safeUrl(instaLink?.url);

  return (
    <NfcScope theme={theme} className="n-link-hub">
      {cover && <div className="n-cover" aria-hidden><img src={cover} alt="" fetchPriority="high" /></div>}
      <main className="n-wrap">
        <header className="n-top">
          <div className="n-logo">{logo ? <img src={logo} alt={`Logo de ${restaurant.name}`} /> : <span aria-hidden>{restaurant.name.trim().slice(0, 1).toUpperCase()}</span>}</div>
          <StatusPill hasHours={status.hasHours} open={status.open} />
        </header>
        <h1 className="n-h1">{restaurant.name}</h1>
        {restaurant.description && <p className="n-tag">{restaurant.description}</p>}
        {table && <div className="n-table"><span className="n-table-mark">{I.check}</span><span><b>{table.label} identificada</b></span></div>}

        {externalMenuUrl ? (
          <a className="n-cta" href={externalMenuUrl} target="_blank" rel="noopener noreferrer">
            <span><small>Cardápio do restaurante</small><b>Abrir cardápio</b></span><span className="n-arr">{I.arrow}</span>
          </a>
        ) : menuOn && (
          <button className="n-cta" type="button" onClick={onOpenMenu}>
            <span><small>Cardápio digital</small><b>Ver o cardápio</b></span><span className="n-arr">{I.arrow}</span>
          </button>
        )}

        {rows.length > 0 && (
          <ul className="n-rows">
            {rows.map((r, n) => {
              const inner = <>{r.icon}<span><b>{r.title}</b><small>{r.sub}</small></span><span className="n-go">{I.arrow}</span></>;
              return (
                <li key={r.key}>
                  {r.href
                    ? <a className="n-row" style={{ '--i': n } as never} href={r.href} target="_blank" rel="noopener noreferrer">{inner}</a>
                    : <button type="button" className="n-row" style={{ '--i': n } as never} onClick={() => open(r.act!)}>{inner}</button>}
                </li>
              );
            })}
          </ul>
        )}

        {(instaUrl || waUrl) && (
          <div className="n-pills">
            {instaUrl && <a className="n-pill" href={instaUrl} target="_blank" rel="noopener noreferrer">{I.ig}Instagram</a>}
            {waUrl && <a className="n-pill" href={waUrl} target="_blank" rel="noopener noreferrer">{I.wa}WhatsApp</a>}
          </div>
        )}

        <footer className="n-foot">
          {settings?.address && <span>{settings.address}</span>}
          {hours && <span>{hours}</span>}
        </footer>
      </main>

      <Sheet open={view !== null} onClose={() => setView(null)} title={TITLES[view ?? last ?? 'wifi']}>
        {(view ?? last) === 'wifi' && wifi && <WifiPanel wifi={wifi} toast={toast} />}
        {(view ?? last) === 'feedback' && <FeedbackForm restaurantId={restaurant.id} googleUrl={reviewUrl} tableToken={table ? token ?? null : null} onToast={toast} />}
      </Sheet>
      {toastNode()}
    </NfcScope>
  );
}

function WifiPanel({ wifi, toast }: { wifi: NonNullable<PublicData['wifi']>; toast(m: string): void }) {
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const hasPassword = wifi.security !== 'nopass' && !!wifi.password;
  const copy = async () => {
    const v = wifi.password ?? '';
    try { await navigator.clipboard.writeText(v); } catch {
      const t = document.createElement('textarea'); t.value = v; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } catch { /* sem permissão de área de transferência */ }
      t.remove();
    }
    buzz(15); toast('Senha copiada'); setCopied(true);
  };
  return (
    <>
      <p>{hasPassword ? 'Copie a senha, abra os ajustes de Wi-Fi e cole.' : 'Rede aberta: é só conectar.'}</p>
      <div className="n-field"><div><span>Rede</span><strong>{wifi.ssid}</strong></div></div>
      {hasPassword && <div className="n-field"><div><span>Senha</span><strong>{wifi.password}</strong></div></div>}
      {hasPassword && <button type="button" className="n-btn" onClick={copy} aria-live="polite">{copied ? 'Copiada ✓' : 'Copiar senha'}</button>}
      <button type="button" className="n-btn ghost" onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}>{showQr ? 'Ocultar QR Code' : 'Conectar com QR Code'}</button>
      {showQr && <div className="n-qr"><QrImage value={wifiQrString(wifi)} size={180} /></div>}
    </>
  );
}
