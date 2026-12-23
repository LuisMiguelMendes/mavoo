import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../../lib/data';
import { env } from '../../lib/env';
import { detectTenant } from '../../lib/tenant';
import { safeUrl } from '../../lib/utils';
import { setFavicon, PUBLIC_FALLBACK_FAVICON } from '../../lib/favicon';
import type { PublicData } from '../../lib/types';
import NotFound from '../NotFound';
import { TemplateRouter } from './TemplateRouter';

type State = { s: 'loading' } | { s: 'missing' } | { s: 'error'; msg: string } | { s: 'ready'; data: PublicData };

/** Resolve o restaurante pelo domínio próprio ou pela rota /r/:slug. */
export function PublicRoute() {
  const { slug: slugParam, token } = useParams();
  const [search] = useSearchParams();
  const tenant = useMemo(() => detectTenant(window.location.hostname, env.platformDomain), []);
  const [state, setState] = useState<State>({ s: 'loading' });

  const host = tenant.kind === 'domain' ? tenant.host : null;
  const slug = slugParam ?? (tenant.kind === 'slug' ? tenant.slug : null);

  useEffect(() => {
    if (!host && !slug) { setState({ s: 'missing' }); return; }
    let alive = true;
    (async () => {
      const { data, error } = await supabase.rpc('get_public_restaurant', { p_host: host, p_slug: slug, p_token: token ?? null });
      if (!alive) return;
      if (error) return setState({ s: 'error', msg: friendlyError(error) });
      if (!data) return setState({ s: 'missing' });
      const d = data as PublicData;
      setState({ s: 'ready', data: d });
      document.title = d.restaurant.name;
      setFavicon(safeUrl(d.restaurant.favicon_url) ?? safeUrl(d.restaurant.logo_url) ?? PUBLIC_FALLBACK_FAVICON);

      // Registra o acesso uma vez por sessão/placa (origem validada também no banco)
      const src = search.get('src') === 'nfc' ? 'nfc' : token ? 'qr' : 'direct';
      const mark = `pv:${d.restaurant.id}:${token ?? '-'}`;
      try {
        if (sessionStorage.getItem(mark)) return;
        sessionStorage.setItem(mark, '1');
      } catch { /* sem sessionStorage: registra mesmo assim */ }
      void supabase.rpc('track_page_view', { p_restaurant_id: d.restaurant.id, p_token: token ?? null, p_path: window.location.pathname, p_source: src });
    })().catch((e) => alive && setState({ s: 'error', msg: friendlyError(e) }));
    return () => { alive = false; };
  }, [host, slug, token, search]);

  if (state.s === 'loading') return <div className="flex min-h-dvh items-center justify-center"><div className="h-6 w-6 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-900" role="status" aria-label="Carregando" /></div>;
  if (state.s === 'missing') return <NotFound />;
  if (state.s === 'error') return <div className="flex min-h-dvh items-center justify-center px-6 text-center text-sm text-red-700" role="alert">{state.msg}</div>;
  return <TemplateRouter data={state.data} token={token ?? null} />;
}
