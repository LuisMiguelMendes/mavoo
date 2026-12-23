import { useEffect, useMemo, useState } from 'react';
import { isOpenNow } from '../../lib/hours';
import { supabase } from '../../lib/supabase';
import { buildLine, variationHasPrice } from '../../lib/comanda';
import { formatMoney, safeUrl } from '../../lib/utils';
import { prefersReducedMotion } from '../../lib/spring';
import type { PublicData, PublicProduct } from '../../lib/types';
import { Sheet } from '../../components/Sheet';
import { useComanda } from './useComanda';
import { ProductSheet } from './ProductSheet';
import { ComandaSheet } from './ComandaSheet';
import { FeedbackForm } from './FeedbackCard';
import { I, NfcScope, Photo, StatusPill, buzz, useToast } from './nfcKit';

export type PublicLayoutKey = 'classic' | 'bar' | 'pizzeria' | 'burger' | 'premium';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Página do cardápio, compartilhada por todos os layouts (classic, bar, pizzeria, burger, premium).
 * O visual é o mesmo do TemplateRestaurante; o que muda entre layouts é só o formato dos cards
 * (classe `menu-cards-*`) e a seção de destaques, escolhidos no painel.
 */
export function PublicPage({ data, token, layout = 'classic', className = '', onBack }: {
  data: PublicData; token: string | null; layout?: PublicLayoutKey; className?: string; onBack?(): void;
}) {
  const { restaurant: r, settings, theme, features, categories, products, table } = data;
  const currency = settings?.currency ?? 'BRL';
  const money = (c: number) => formatMoney(c, currency);
  const tz = settings?.timezone ?? 'America/Sao_Paulo';
  const externalMenuUrl = settings?.menu_source === 'external' ? safeUrl(settings.external_menu_url) : null;
  const menuOn = !externalMenuUrl && settings?.menu_source !== 'external' && features.menu === true && (products.length > 0 || categories.length > 0);
  // Envio de pedido só existe quando a visita veio do QR de uma mesa.
  // Links públicos continuam permitindo montar uma comanda local de demonstração.
  const ordersOn = menuOn && features.orders === true && table !== null;
  const comandaOn = menuOn && (features.comanda === true || ordersOn);
  const [orderOptions, setOrderOptions] = useState({ loaded: false, pickup: true, delivery: false, dineIn: true, deliveryFeeCents: 0 });
  const feedbackOn = features.feedback === true;
  const comanda = useComanda(r.id);
  const { toast, node: toastNode } = useToast();

  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);
  const status = useMemo(() => isOpenNow(settings?.opening_hours, tz, now), [settings, tz, now]);

  const [product, setProduct] = useState<PublicProduct | null>(null);
  const [showComanda, setShowComanda] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [tagSel, setTagSel] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    if (!ordersOn) { setOrderOptions((old) => ({ ...old, loaded: true })); return () => { alive = false; }; }
    void supabase.rpc('get_public_order_options', { p_restaurant_id: r.id }).then(({ data }) => {
      if (alive && data) {
        const options = data as { enabled?: boolean; pickup?: boolean; delivery?: boolean; dine_in?: boolean; delivery_fee_cents?: number };
        setOrderOptions({ loaded: true, pickup: options.pickup === true, delivery: options.delivery === true, dineIn: options.dine_in === true, deliveryFeeCents: Number(options.delivery_fee_cents ?? 0) });
      } else if (alive) setOrderOptions((old) => ({ ...old, loaded: true }));
    });
    return () => { alive = false; };
  }, [ordersOn, r.id]);

  // grade ou lista: o painel define o padrão; se liberar, o cliente alterna (lembrado neste aparelho)
  const canToggleView = theme?.visual_options?.view_toggle !== false;
  const showCategoryNumbers = theme?.visual_options?.show_category_numbers !== false;
  const viewKey = `menuview:${r.id}`;
  const [pickedView, setPickedView] = useState<'grid' | 'list' | null>(() => {
    try { const v = localStorage.getItem(viewKey); return v === 'grid' || v === 'list' ? v : null; } catch { return null; }
  });
  const adminView: 'grid' | 'list' = /\bmenu-cards-list\b/.test(className) ? 'list' : 'grid';
  const view = canToggleView && pickedView ? pickedView : adminView;
  const chooseView = (v: 'grid' | 'list') => {
    buzz(6); setPickedView(v);
    try { localStorage.setItem(viewKey, v); } catch { /* sem armazenamento: vale só nesta visita */ }
  };

  const groups = useMemo(() => {
    const g = categories.map((c) => ({ id: c.id, name: c.name, description: c.description, items: products.filter((p) => p.category_id === c.id) }));
    const loose = products.filter((p) => !p.category_id || !categories.some((c) => c.id === p.category_id));
    if (loose.length) g.push({ id: 'outros', name: 'Outros', description: null, items: loose });
    return g.filter((x) => x.items.length > 0);
  }, [categories, products]);

  const allTags = useMemo(() => [...new Set(products.flatMap((p) => p.tags))], [products]);
  const qn = norm(query.trim());
  const filtering = qn !== '' || tagSel.length > 0;
  const visible = useMemo(() => {
    const match = (p: PublicProduct) => (!qn || norm(`${p.name} ${p.description ?? ''}`).includes(qn)) && tagSel.every((t) => p.tags.includes(t));
    return groups.map((g, i) => ({ ...g, no: i + 1, items: g.items.filter(match) })).filter((g) => g.items.length > 0);
  }, [groups, qn, tagSel]);

  const hideFeatured = layout === 'premium' && theme?.visual_options?.show_featured === false;
  const featured = useMemo(() => (hideFeatured || filtering ? [] : products.filter((p) => p.is_featured && p.is_available)), [products, hideFeatured, filtering]);

  // scroll-spy: destaca a categoria que está no topo e mantém o chip visível na barra
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || visible.length < 2) return;
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActiveCat(e.target.id.replace('sec-', '')); });
    }, { rootMargin: '-25% 0px -70% 0px' });
    visible.forEach((g) => { const el = document.getElementById(`sec-${g.id}`); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!activeCat) return;
    document.getElementById(`nav-${activeCat}`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [activeCat]);

  const goTo = (id: string) => {
    buzz(6); setActiveCat(id);
    document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };
  const quickAdd = (p: PublicProduct) => {
    if (p.options.length) { setProduct(p); return; }
    comanda.add(buildLine(p, null, [])); buzz(12); toast(`${p.name} na comanda`);
  };
  const toggleTag = (t: string) => { buzz(6); setTagSel((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t])); };

  const barOn = comandaOn && comanda.count > 0;
  const baseClass = canToggleView && pickedView ? className.replace(/\bmenu-cards-\w+\b/g, '').trim() : className;
  const scopeClass = `n-menu ${baseClass} ${canToggleView && pickedView ? `menu-cards-${pickedView}` : ''} ${hideFeatured ? 'n-menu-hide-featured' : ''}`;

  return (
    <NfcScope theme={theme} className={scopeClass}>
      <main className="n-wrap">
        <header className="n-mh">
          {onBack && <button type="button" className="n-back" onClick={onBack} aria-label="Voltar para o início">{I.back}</button>}
          <StatusPill hasHours={status.hasHours} open={status.open} />
        </header>
        <h1 className="n-mt"><small>Cardápio</small>{r.name}</h1>
        {table && <div className="n-table"><span className="n-table-mark">{I.check}</span><span><b>{table.label} identificada</b></span></div>}

        {menuOn ? (
          <>
            {featured.length > 0 && (
              <div className="n-hl">
                {featured.map((p) => (
                  <button key={p.id} type="button" className="n-hc" onClick={() => setProduct(p)} aria-label={`Ver ${p.name}`}>
                    <Photo src={safeUrl(p.images[0])} name={p.name} />
                    <span className="n-tx"><em>Mais pedido</em><b>{p.name}</b><span>{money(p.promo_price_cents ?? p.price_cents)}</span></span>
                  </button>
                ))}
              </div>
            )}

            <div className="n-tools">
              <label className="n-search">
                {I.search}
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar no cardápio" autoComplete="off" aria-label="Buscar no cardápio" />
              </label>
              {canToggleView && (
                <div className="n-vt" role="group" aria-label="Modo de exibição">
                  <button type="button" aria-pressed={view === 'grid'} aria-label="Ver em grade" onClick={() => chooseView('grid')}>{I.grid}</button>
                  <button type="button" aria-pressed={view === 'list'} aria-label="Ver em lista" onClick={() => chooseView('list')}>{I.list}</button>
                </div>
              )}
            </div>
            {allTags.length > 0 && (
              <div className="n-tags">
                {allTags.map((t) => <button key={t} type="button" className="n-tgb" aria-pressed={tagSel.includes(t)} onClick={() => toggleTag(t)}>{t}</button>)}
              </div>
            )}
            {visible.length > 0 && (
              <nav className="n-catnav" aria-label="Categorias">
                {visible.map((g) => <button key={g.id} id={`nav-${g.id}`} type="button" className={`n-cn ${activeCat === g.id ? 'on' : ''}`} onClick={() => goTo(g.id)}>{g.name}</button>)}
              </nav>
            )}

            {visible.length > 0 ? visible.map((g) => (
              <section key={g.id} id={`sec-${g.id}`} className="n-sec" aria-labelledby={`sec-t-${g.id}`}>
                <header className="n-ch">
                  {showCategoryNumbers && <span className="n-no" aria-hidden>{String(g.no).padStart(2, '0')}</span>}
                  <h2 id={`sec-t-${g.id}`}>{g.name}</h2>
                  <p>{g.description || `${g.items.length} ${g.items.length === 1 ? 'item' : 'itens'}`}</p>
                </header>
                <div className="n-grid">
                  {g.items.map((p, n) => <Card key={p.id} p={p} n={n} money={money} canAdd={comandaOn} onOpen={() => setProduct(p)} onAdd={() => quickAdd(p)} />)}
                </div>
              </section>
            )) : (
              <div className="n-empty">{groups.length === 0 ? <b>O cardápio ainda não foi publicado.</b> : <><b>Nada por aqui.</b><br />Tente outra palavra ou limpe os filtros.</>}</div>
            )}

            <p className="n-aviso">Valores sujeitos a alteração. Avise o garçom sobre alergias ou restrições.</p>
          </>
        ) : externalMenuUrl ? (
          <div className="n-note"><b>Cardápio do restaurante</b><span>O cardápio é mantido em outro endereço.</span><a className="n-btn" href={externalMenuUrl} target="_blank" rel="noopener noreferrer">Abrir cardápio próprio</a></div>
        ) : (
          <div className="n-note"><b>Consulte o atendimento</b><span>Entre em contato com o restaurante para conhecer as opções disponíveis.</span></div>
        )}

        {feedbackOn && (
          <button type="button" className="n-mini" onClick={() => { buzz(8); setShowFeedback(true); }}>{I.chat}<span>Como foi por aqui?</span>{I.arrow}</button>
        )}
      </main>

      {comandaOn && (
        <button type="button" className={`n-bar ${barOn ? 'on' : ''}`} onClick={() => setShowComanda(true)} aria-label="Abrir minha comanda" aria-hidden={!barOn} tabIndex={barOn ? 0 : -1}>
          <span className="n-bg">{I.bag}<b key={comanda.count}>{comanda.count}</b></span>
          <span className="n-bl">{ordersOn ? 'Seu pedido' : 'Minha comanda'}<small>{comanda.count} {comanda.count === 1 ? 'item' : 'itens'}</small></span>
          <strong>{money(comanda.subtotal)}</strong>
        </button>
      )}

      <ProductSheet product={product} money={money} canAdd={comandaOn} onClose={() => setProduct(null)} onAdd={(line) => { comanda.add(line); setProduct(null); buzz(12); toast(`${line.qty > 1 ? `${line.qty}× ` : ''}${line.name} na comanda`); }} />
      <ComandaSheet open={showComanda} onClose={() => setShowComanda(false)} comanda={comanda} money={money} tableLabel={table?.label ?? null} restaurantName={r.name} restaurantId={r.id} orderEnabled={ordersOn} orderOptions={orderOptions} tableToken={table ? token : null} />
      {feedbackOn && (
        <Sheet open={showFeedback} onClose={() => setShowFeedback(false)} title="Como foi por aqui?">
          <FeedbackForm restaurantId={r.id} googleUrl={safeUrl(settings?.google_review_url)} tableToken={table ? token : null} onToast={toast} />
        </Sheet>
      )}
      {toastNode(barOn ? 'up' : '')}
    </NfcScope>
  );
}

function Price({ p, money }: { p: PublicProduct; money(c: number): string }) {
  if (!p.is_available) return <span className="n-price">Indisponível</span>;
  const variations = p.options.filter((o) => o.kind === 'variation');
  // variação sem preço mantém o preço do produto; só mostra "a partir de" se os preços realmente diferem
  const base = p.promo_price_cents ?? p.price_cents;
  const prices = variations.map((o) => (variationHasPrice(o) ? o.price_cents : base));
  if (prices.length && prices.some((c) => c !== prices[0])) return <span className="n-price"><small>a partir de </small>{money(Math.min(...prices))}</span>;
  if (prices.length && variations.some(variationHasPrice)) return <span className="n-price">{money(prices[0])}</span>;
  if (p.promo_price_cents !== null) return <span className="n-price"><s>{money(p.price_cents)}</s>{money(p.promo_price_cents)}</span>;
  return <span className="n-price">{money(p.price_cents)}</span>;
}

function Card({ p, n, money, canAdd, onOpen, onAdd }: { p: PublicProduct; n: number; money(c: number): string; canAdd: boolean; onOpen(): void; onAdd(): void }) {
  return (
    <article className={`n-cd ${p.is_available ? '' : 'off'}`} style={{ animationDelay: `${Math.min(n, 8) * 50}ms` }} tabIndex={0} role="button" aria-label={`Ver ${p.name}`}
      onClick={onOpen} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onOpen(); } }}>
      <div className="n-pw">
        <Photo src={safeUrl(p.images[0])} name={p.name} />
        {canAdd && p.is_available && (
          <button type="button" className="n-add" aria-label={`Adicionar ${p.name} à comanda`} onClick={(e) => { e.stopPropagation(); onAdd(); }}>{I.plus}</button>
        )}
      </div>
      <div className="n-ct">
        <h3>{p.name}</h3>
        {p.description && <p>{p.description}</p>}
        <div className="n-meta">
          <Price p={p} money={money} />
          {p.promo_price_cents !== null && p.is_available && <span className="n-tg promo">Oferta</span>}
          {p.tags.map((t) => <span key={t} className="n-tg">{t}</span>)}
        </div>
      </div>
    </article>
  );
}
