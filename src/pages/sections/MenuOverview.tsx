import { Link } from 'react-router-dom';
import { ExternalLink, Utensils } from 'lucide-react';
import { env } from '../../lib/env';
import { buildUrls } from '../../lib/tenant';
import { formatMoney } from '../../lib/utils';
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader } from '../../components/ui';
import { useManager } from '../admin/ctx';
import { useMenu } from './Products';

export default function MenuOverview() {
  const { restaurant, mode } = useManager();
  const { data, loading, error, reload } = useMenu(restaurant.id);
  const base = mode === 'super' ? `/admin/restaurantes/${restaurant.id}` : `/painel/${restaurant.id}`;
  const urls = buildUrls({ slug: restaurant.slug, domains: [], platformDomain: env.platformDomain, origin: window.location.origin });
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;

  const groups = [...data.categories.map((c) => ({ id: c.id as string | null, name: c.name })), { id: null, name: 'Sem categoria' }]
    .map((g) => ({ ...g, items: data.products.filter((p) => p.category_id === g.id) }))
    .filter((g) => g.items.length > 0 || g.id !== null);

  return (
    <>
      <PageHeader title="Cardápio" desc="Visão do cardápio como o cliente vê, por categoria."
        actions={<>
          <Link to={`${base}/categorias`} className="press inline-flex h-10 items-center rounded-lg border border-neutral-200 bg-white px-4 text-sm font-medium hover:bg-neutral-50">Categorias</Link>
          <Link to={`${base}/produtos`} className="press inline-flex h-10 items-center rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white">Produtos</Link>
          <a href={urls.home} target="_blank" rel="noreferrer" className="press inline-flex h-10 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-4 text-sm font-medium hover:bg-neutral-50"><ExternalLink className="h-4 w-4" />Abrir</a>
        </>} />
      {data.products.length === 0 && data.categories.length === 0 ? (
        <Empty icon={<Utensils className="h-8 w-8" />} title="Cardápio vazio" desc="Crie categorias e produtos para publicar o cardápio." />
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <Card key={g.id ?? 'none'} className="p-4">
              <h2 className="text-sm font-semibold">{g.name} <span className="font-normal text-neutral-400">· {g.items.length}</span></h2>
              {g.items.length === 0 ? <p className="mt-2 text-xs text-neutral-400">Sem produtos nesta categoria.</p> : (
                <ul className="mt-2 divide-y divide-neutral-100">
                  {g.items.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className={p.is_available ? '' : 'text-neutral-400 line-through'}>{p.name} {p.is_featured && <Badge tone="amber">Destaque</Badge>}</span>
                      <span className="tabular-nums text-neutral-600">{formatMoney(p.promo_price_cents ?? p.price_cents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
