import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { env } from '../../lib/env';
import { buildUrls } from '../../lib/tenant';
import { Card, ErrorBox, Loading, PageHeader } from '../../components/ui';
import { useManager } from '../admin/ctx';
import { QrImage } from '../../components/QrImage';

interface M {
  products: number; categories: number; tables: number; feedbacks: number; unread_feedbacks: number; feedback_avg: number | null;
  views_7d?: number; views_30d?: number; by_day?: { day: string; views: number }[]; by_source?: Record<string, number>;
}

export default function Overview() {
  const { restaurant, mode } = useManager();
  const { data, loading, error, reload } = useData(async () => must(await supabase.rpc('restaurant_metrics', { p_restaurant_id: restaurant.id })) as M, [restaurant.id]);
  const { data: domains } = useData(async () => must(await supabase.from('restaurant_domains').select('domain, status, is_primary').eq('restaurant_id', restaurant.id)), [restaurant.id]);
  const urls = buildUrls({ slug: restaurant.slug, domains: domains ?? [], platformDomain: env.platformDomain, origin: window.location.origin });

  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  const days = data.by_day ?? [];
  const max = Math.max(1, ...days.map((d) => d.views));
  const base = mode === 'super' ? `/admin/restaurantes/${restaurant.id}` : `/painel/${restaurant.id}`;
  const src = data.by_source ?? {};
  const srcTotal = (src.qr ?? 0) + (src.nfc ?? 0) + (src.direct ?? 0);

  return (
    <>
      <PageHeader title="Visão geral" desc={`Resumo de ${restaurant.name}.`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Produtos', data.products, `${base}/produtos`],
          ['Categorias', data.categories, `${base}/categorias`],
          ['Mesas', data.tables, `${base}/mesas`],
          ['Feedbacks', data.feedbacks, `${base}/feedbacks`],
        ].map(([l, v, to]) => (
          <Link key={l as string} to={to as string}><Card className="p-4 transition hover:border-neutral-300"><p className="text-xs font-medium text-neutral-500">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p></Card></Link>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold">Acessos nos últimos 30 dias</h2>
            {data.views_30d !== undefined && <p className="text-xs text-neutral-500"><b className="tabular-nums">{data.views_7d}</b> em 7 dias · <b className="tabular-nums">{data.views_30d}</b> em 30</p>}
          </div>
          {data.by_day ? (
            <>
              <div className="mt-4 flex h-28 items-end gap-[3px]" role="img" aria-label="Gráfico de acessos por dia">
                {days.map((d) => (
                  <div key={d.day} title={`${new Date(d.day + 'T12:00:00').toLocaleDateString('pt-BR')}: ${d.views}`}
                    className="flex-1 rounded-t bg-neutral-900/80" style={{ height: `${Math.max(d.views ? 6 : 2, (d.views / max) * 100)}%`, opacity: d.views ? 1 : 0.15 }} />
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-neutral-500">
                <span>QR Code: <b className="text-neutral-900">{src.qr ?? 0}</b></span>
                <span>NFC: <b className="text-neutral-900">{src.nfc ?? 0}</b></span>
                <span>Direto: <b className="text-neutral-900">{src.direct ?? 0}</b></span>
                {srcTotal === 0 && <span>Sem acessos ainda.</span>}
              </div>
            </>
          ) : <p className="mt-3 text-sm text-neutral-500">Você não tem permissão para ver métricas de acesso.</p>}
        </Card>
        <Card className="flex flex-col items-center p-5 text-center">
          <h2 className="text-sm font-semibold">Página pública</h2>
          <QrImage value={urls.home} size={140} className="mt-3 rounded-lg" />
          <a href={urls.home} target="_blank" rel="noreferrer" className="mt-3 break-all text-xs text-neutral-600 underline">{urls.home}</a>
          {data.feedback_avg !== null && <p className="mt-4 text-xs text-neutral-500">Nota média: <b className="text-neutral-900">{data.feedback_avg}</b> ({data.unread_feedbacks} não lidos)</p>}
        </Card>
      </div>
    </>
  );
}
