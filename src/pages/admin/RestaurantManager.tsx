import { lazy, Suspense, useMemo, type ComponentType } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, BarChart3, ClipboardList, ExternalLink, Globe, LayoutList, LogOut, MessageSquare, Palette, QrCode, Settings,
  Star, ToggleRight, Users, Utensils, Link2, Wifi, Info, Tags,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { memberCan } from '../../lib/permissions';
import { useAuth } from '../../lib/auth';
import { env } from '../../lib/env';
import { buildUrls } from '../../lib/tenant';
import { cn } from '../../lib/utils';
import type { Perm, RestaurantRow } from '../../lib/types';
import { Badge, ErrorBox, Loading } from '../../components/ui';
import { ManagerContext } from './ctx';

const sec = (f: () => Promise<{ default: ComponentType }>) => lazy(f);
const Overview = sec(() => import('../sections/Overview'));
const Identity = sec(() => import('../sections/Identity'));
const InfoSection = sec(() => import('../sections/InfoSection'));
const MenuOverview = sec(() => import('../sections/MenuOverview'));
const Categories = sec(() => import('../sections/Categories'));
const Products = sec(() => import('../sections/Products'));
const Featured = sec(() => import('../sections/Featured'));
const LinksSection = sec(() => import('../sections/LinksSection'));
const WifiSection = sec(() => import('../sections/WifiSection'));
const TablesSection = sec(() => import('../sections/TablesSection'));
const Feedbacks = sec(() => import('../sections/Feedbacks'));
const OrdersSection = sec(() => import('../sections/OrdersSection'));
const Domains = sec(() => import('../sections/Domains'));
const Features = sec(() => import('../sections/Features'));
const UsersSection = sec(() => import('../sections/UsersSection'));
const SettingsSection = sec(() => import('../sections/SettingsSection'));

interface Section { key: string; label: string; icon: typeof Info; perm?: Perm; superOnly?: boolean; C: ComponentType }

// Ordem e nomes seguem a especificação (15 áreas). "Domínios", "Funcionalidades", "Usuários" e
// "Configurações" são exclusivas do Super Admin — o cliente nunca vê nem consegue alterar (RLS também bloqueia).
const SECTIONS: Section[] = [
  { key: 'visao-geral', label: 'Visão geral', icon: BarChart3, C: Overview },
  { key: 'identidade', label: 'Identidade visual', icon: Palette, perm: 'theme', C: Identity },
  { key: 'informacoes', label: 'Informações', icon: Info, perm: 'info', C: InfoSection },
  { key: 'cardapio', label: 'Cardápio', icon: Utensils, perm: 'menu', C: MenuOverview },
  { key: 'categorias', label: 'Categorias', icon: Tags, perm: 'menu', C: Categories },
  { key: 'produtos', label: 'Produtos', icon: LayoutList, perm: 'menu', C: Products },
  { key: 'destaques', label: 'Destaques e promoções', icon: Star, perm: 'menu', C: Featured },
  { key: 'links', label: 'Links e redes sociais', icon: Link2, perm: 'links', C: LinksSection },
  { key: 'wifi', label: 'Wi-Fi', icon: Wifi, perm: 'wifi', C: WifiSection },
  { key: 'mesas', label: 'Mesas e QR Codes', icon: QrCode, perm: 'tables', C: TablesSection },
  { key: 'feedbacks', label: 'Feedbacks', icon: MessageSquare, perm: 'feedbacks', C: Feedbacks },
  { key: 'pedidos', label: 'Pedidos', icon: ClipboardList, perm: 'orders', C: OrdersSection },
  { key: 'dominios', label: 'Domínios', icon: Globe, superOnly: true, C: Domains },
  { key: 'funcionalidades', label: 'Funcionalidades', icon: ToggleRight, superOnly: true, C: Features },
  { key: 'usuarios', label: 'Usuários', icon: Users, superOnly: true, C: UsersSection },
  { key: 'configuracoes', label: 'Configurações', icon: Settings, superOnly: true, C: SettingsSection },
];

const STATUS = { active: { l: 'Ativo', t: 'green' }, inactive: { l: 'Desativado', t: 'amber' }, archived: { l: 'Arquivado', t: 'gray' } } as const;

export default function RestaurantManager({ mode }: { mode: 'super' | 'panel' }) {
  const { id = '', section = 'visao-geral' } = useParams();
  const { isSuper, memberships, signOut } = useAuth();
  const nav = useNavigate();
  const base = mode === 'super' ? `/admin/restaurantes/${id}` : `/painel/${id}`;

  const { data: restaurant, loading, error, reload } = useData(async () => {
    const { data, error: e } = await supabase.from('restaurants').select('id, slug, name, description, logo_url, cover_url, favicon_url, status, created_at').eq('id', id).maybeSingle();
    if (e) throw e;
    return data as RestaurantRow | null;
  }, [id]);
  const { data: ordersFeature, loading: ordersFeatureLoading } = useData(async () => {
    const { data, error: e } = await supabase.from('restaurant_features').select('enabled').eq('restaurant_id', id).eq('feature_key', 'orders').maybeSingle();
    if (e) throw e;
    return data as { enabled: boolean } | null;
  }, [id]);

  const membership = memberships.find((m) => m.restaurant_id === id);
  const can = useMemo(() => (perm: Perm) => isSuper || memberCan(membership, perm), [isSuper, membership]);
  const asSuper = mode === 'super' && isSuper;

  const visible = SECTIONS.filter((s) => (s.key !== 'pedidos' || ordersFeature?.enabled === true) && (s.superOnly ? asSuper : s.perm ? can(s.perm) : true));
  const current = visible.find((s) => s.key === section);

  if (loading) return <Loading />;
  if (error) return <div className="p-6"><ErrorBox message={error} onRetry={reload} /></div>;
  if (!restaurant || (!isSuper && !membership)) return <Navigate to={mode === 'super' ? '/admin/restaurantes' : '/painel'} replace />;
  if (section === 'pedidos' && ordersFeatureLoading) return <Loading />;
  if (!current) return <Navigate to={base} replace />;

  const urls = buildUrls({ slug: restaurant.slug, domains: [], platformDomain: env.platformDomain, origin: window.location.origin });
  const Body = current.C;

  return (
    <ManagerContext.Provider value={{ restaurant, mode, isSuper: asSuper, can, reload }}>
      <div className="admin-shell restaurant-manager-shell min-h-dvh lg:flex">
        <aside className="glass-chrome restaurant-manager-sidebar z-20 border-b lg:sticky lg:top-3 lg:ml-3 lg:mt-3 lg:h-[calc(100dvh-24px)] lg:w-[270px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0">
          <div className="flex items-center gap-2 px-4 pt-4 lg:px-5 lg:pt-6">
            {mode === 'super' ? (
              <Link to="/admin/restaurantes" className="press flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-900"><ArrowLeft className="h-3.5 w-3.5" />Restaurantes</Link>
            ) : memberships.length > 1 ? (
              <Link to="/painel" className="press flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-neutral-900"><ArrowLeft className="h-3.5 w-3.5" />Trocar</Link>
            ) : null}
            <img src="/brand/mavoo-logo.png" alt="Mavoo" className="ml-auto h-auto w-24" />
          </div>
          <div className="px-4 pb-3 pt-2 lg:px-5">
            <p className="truncate text-base font-semibold tracking-tight">{restaurant.name}</p>
            <div className="mt-1 flex items-center gap-2">
              <Badge tone={STATUS[restaurant.status].t}>{STATUS[restaurant.status].l}</Badge>
              <a href={urls.home} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-900"><ExternalLink className="h-3 w-3" />Ver página</a>
            </div>
          </div>
          <nav className="restaurant-manager-nav flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:pb-6" aria-label="Seções">
            {visible.map(({ key, label, icon: Icon }) => (
              <Link key={key} to={key === 'visao-geral' ? base : `${base}/${key}`} aria-current={key === current.key ? 'page' : undefined}
                className={cn('press restaurant-manager-nav-item flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium',
                  key === current.key ? 'restaurant-manager-nav-active' : 'restaurant-manager-nav-idle')}>
                <Icon className="h-4 w-4" />{label}
              </Link>
            ))}
          </nav>
          {mode === 'panel' && (
            <div className="hidden px-5 pb-6 lg:block">
              <button onClick={async () => { await signOut(); nav('/login'); }} className="press flex items-center gap-2 text-sm text-neutral-600 hover:text-neutral-900"><LogOut className="h-4 w-4" />Sair</button>
            </div>
          )}
        </aside>
        <main className="min-w-0 flex-1 px-4 py-6 lg:px-10 lg:py-8">
          <div className="mx-auto max-w-4xl">
            {restaurant.status !== 'active' && (
              <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-800">Este restaurante está {restaurant.status === 'inactive' ? 'desativado' : 'arquivado'}: a página pública não está no ar.</p>
            )}
            <div key={current.key} className="screen-arrive"><Suspense fallback={<Loading />}><Body /></Suspense></div>
            {mode === 'panel' && <div className="mt-10 lg:hidden"><button onClick={async () => { await signOut(); nav('/login'); }} className="flex items-center gap-2 text-sm text-neutral-600"><LogOut className="h-4 w-4" />Sair</button></div>}
          </div>
        </main>
      </div>
    </ManagerContext.Provider>
  );
}
