import { Link } from 'react-router-dom';
import { Activity, Archive, ArrowUpRight, Building2, CircleDollarSign, Clock3, Eye, Store, Table2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { Card, ErrorBox, Loading } from '../../components/ui';
import { formatMoney } from '../../lib/utils';

interface Metrics {
  restaurants_total: number; restaurants_active: number; restaurants_inactive: number; restaurants_archived: number;
  views_7d: number; views_30d: number; tables: number; domains_pending: number; mrr_cents: number;
  subs_by_status: Record<string, number>; subs_by_plan: Record<string, number>;
  top: { id: string; name: string; views: number }[];
}

const STATUS_LABEL: Record<string, string> = { trial: 'Em teste', active: 'Ativas', past_due: 'Em atraso', canceled: 'Canceladas' };

function Stat({ label, value, hint, to, icon: Icon, tone = 'neutral' }: {
  label: string; value: string | number; hint?: string; to?: string; icon: typeof Store; tone?: 'neutral' | 'orange' | 'green';
}) {
  const body = (
    <Card className={`super-admin-stat super-admin-stat-${tone} h-full p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-neutral-500">{label}</p>
          <p className="mt-2 text-[1.7rem] font-semibold leading-none tracking-[-0.04em] tabular-nums text-neutral-950">{value}</p>
        </div>
        <span className="super-admin-stat-icon grid h-9 w-9 shrink-0 place-items-center rounded-xl">
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
        </span>
      </div>
      {hint && <p className="mt-3 text-xs text-neutral-500">{hint}</p>}
    </Card>
  );
  return to ? <Link className="block rounded-2xl focus-visible:outline-offset-4" to={to}>{body}</Link> : body;
}

export default function SuperDashboard() {
  const { data, loading, error, reload } = useData(async () => must(await supabase.rpc('platform_metrics')) as Metrics, []);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  const topMax = Math.max(1, ...data.top.map((t) => t.views));
  const stats = [
    { label: 'Restaurantes', value: data.restaurants_total, hint: 'Estabelecimentos cadastrados', icon: Building2, to: '/admin/restaurantes' },
    { label: 'Ativos', value: data.restaurants_active, hint: 'Com página disponível', icon: Store, tone: 'green' as const },
    { label: 'Desativados', value: data.restaurants_inactive, hint: 'Temporariamente fora do ar', icon: Clock3 },
    { label: 'Arquivados', value: data.restaurants_archived, hint: 'Acesso suspenso', icon: Archive },
    { label: 'Acessos · 7 dias', value: data.views_7d.toLocaleString('pt-BR'), hint: `${data.views_30d.toLocaleString('pt-BR')} nos últimos 30 dias`, icon: Activity, tone: 'orange' as const },
    { label: 'Mesas cadastradas', value: data.tables, hint: 'Em todos os restaurantes', icon: Table2 },
    { label: 'Domínios pendentes', value: data.domains_pending, hint: 'Aguardando ativação', icon: Eye },
    { label: 'Receita mensal recorrente', value: formatMoney(data.mrr_cents), hint: 'Assinaturas ativas', icon: CircleDollarSign, tone: 'green' as const },
  ];

  return (
    <div className="super-admin-dashboard">
      <header className="super-admin-heading mb-7 sm:mb-8">
        <p className="super-admin-eyebrow"><span /> Administração da plataforma</p>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-[-0.045em] text-neutral-950 sm:text-[2.55rem]">Resumo da plataforma</h1>
            <p className="mt-2 text-sm text-neutral-500">Acompanhe o movimento e a situação das lojas.</p>
          </div>
          <Link to="/admin/restaurantes" className="super-admin-quick-link press inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
            Ver restaurantes <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <section aria-label="Indicadores da plataforma" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4">
        {stats.map((s) => <Stat key={s.label} {...s} />)}
      </section>

      <section className="mt-5 grid gap-4 xl:grid-cols-[0.9fr_1.1fr]" aria-label="Detalhamento da plataforma">
        <Card className="super-admin-panel p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div><p className="super-admin-eyebrow">Assinaturas</p><h2 className="mt-1 text-lg font-semibold tracking-tight">Planos por situação</h2></div>
            <span className="super-admin-panel-symbol"><CircleDollarSign className="h-4 w-4" /></span>
          </div>
          {Object.keys(data.subs_by_status).length === 0 ? <p className="mt-6 text-sm text-neutral-500">Nenhuma assinatura ainda.</p> : (
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {Object.entries(data.subs_by_status).map(([key, count]) => (
                <div key={key} className="super-admin-detail-row flex items-center justify-between gap-3 rounded-xl px-3.5 py-3">
                  <span className="text-sm text-neutral-600">{STATUS_LABEL[key] ?? key}</span><span className="text-sm font-semibold tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          )}
          {Object.keys(data.subs_by_plan).length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2 border-t border-neutral-200/70 pt-4">
              {Object.entries(data.subs_by_plan).map(([key, count]) => <span key={key} className="super-admin-chip rounded-full px-3 py-1.5 text-xs">{key}<b className="ml-2">{count}</b></span>)}
            </div>
          )}
        </Card>

        <Card className="super-admin-panel p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div><p className="super-admin-eyebrow">Descoberta</p><h2 className="mt-1 text-lg font-semibold tracking-tight">Lojas com mais acessos</h2></div>
            <span className="super-admin-panel-symbol"><Activity className="h-4 w-4" /></span>
          </div>
          {data.top.length === 0 ? <p className="mt-6 text-sm text-neutral-500">Sem acessos registrados nos últimos 30 dias.</p> : (
            <ol className="mt-5 space-y-4">
              {data.top.map((restaurant, index) => (
                <li key={restaurant.id}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <Link className="flex min-w-0 items-center gap-2 text-sm font-medium hover:text-neutral-600" to={`/admin/restaurantes/${restaurant.id}`}>
                      <span className="super-admin-rank grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[11px] font-semibold">{index + 1}</span>
                      <span className="truncate">{restaurant.name}</span>
                    </Link>
                    <span className="shrink-0 text-xs font-medium tabular-nums text-neutral-500">{restaurant.views.toLocaleString('pt-BR')}</span>
                  </div>
                  <div className="super-admin-meter h-1.5 overflow-hidden rounded-full"><div className="h-full rounded-full" style={{ width: `${(restaurant.views / topMax) * 100}%` }} /></div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </section>
    </div>
  );
}
