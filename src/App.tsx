import { lazy, Suspense, useEffect, useMemo, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { env, isConfigured } from './lib/env';
import { detectTenant } from './lib/tenant';
import { useAuth } from './lib/auth';
import { Loading } from './components/ui';
import { PublicRoute } from './pages/public/PublicRoute';
import NotFound from './pages/NotFound';
import { setFavicon, PLATFORM_FAVICON, PUBLIC_FALLBACK_FAVICON } from './lib/favicon';
import Login from './pages/auth/Login';
import Landing from './pages/auth/Landing';

// Painéis são carregados sob demanda: a página pública (mobile) fica leve.
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const SuperDashboard = lazy(() => import('./pages/admin/SuperDashboard'));
const RestaurantsList = lazy(() => import('./pages/admin/RestaurantsList'));
const TemplatesAdmin = lazy(() => import('./pages/admin/TemplatesAdmin'));
const AuditPage = lazy(() => import('./pages/admin/AuditPage'));
const RestaurantManager = lazy(() => import('./pages/admin/RestaurantManager'));
const PanelEntry = lazy(() => import('./pages/admin/PanelEntry'));

function ConfigMissing() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-6 text-neutral-800">
      <h1 className="text-2xl font-semibold tracking-tight">Configuração pendente</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Defina <code className="rounded bg-neutral-100 px-1">VITE_SUPABASE_URL</code> e{' '}
        <code className="rounded bg-neutral-100 px-1">VITE_SUPABASE_ANON_KEY</code> no arquivo <code className="rounded bg-neutral-100 px-1">.env</code>{' '}
        (veja <code className="rounded bg-neutral-100 px-1">.env.example</code>) e reinicie o servidor.
      </p>
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, user } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

function RequireSuper({ children }: { children: ReactNode }) {
  const { loading, isSuper } = useAuth();
  if (loading) return <Loading />;
  if (!isSuper) return <Navigate to="/painel" replace />;
  return <>{children}</>;
}

function Home() {
  const tenant = useMemo(() => detectTenant(window.location.hostname, env.platformDomain), []);
  return tenant.kind === 'platform' ? <Landing /> : <PublicRoute />;
}

function FaviconMode() {
  const location = useLocation();
  const tenant = useMemo(() => detectTenant(window.location.hostname, env.platformDomain), []);
  const isPublic = location.pathname.startsWith('/r/') || location.pathname.startsWith('/t/') ||
    (location.pathname === '/' && tenant.kind !== 'platform');
  useEffect(() => {
    setFavicon(isPublic ? PUBLIC_FALLBACK_FAVICON : PLATFORM_FAVICON);
  }, [isPublic, location.pathname]);
  return null;
}

export default function App() {
  if (!isConfigured) return <ConfigMissing />;
  return (
    <Suspense fallback={<Loading />}>
      <FaviconMode />
      <Routes>
        {/* Público */}
        <Route path="/" element={<Home />} />
        <Route path="/t/:token" element={<PublicRoute />} />
        <Route path="/r/:slug" element={<PublicRoute />} />
        <Route path="/r/:slug/t/:token" element={<PublicRoute />} />

        <Route path="/login" element={<Login />} />

        {/* Super Admin — "Meu painel" */}
        <Route path="/admin" element={<RequireAuth><RequireSuper><AdminLayout /></RequireSuper></RequireAuth>}>
          <Route index element={<SuperDashboard />} />
          <Route path="restaurantes" element={<RestaurantsList />} />
          <Route path="layouts" element={<TemplatesAdmin />} />
          <Route path="restaurantes/:id/:section?" element={<RestaurantManager mode="super" />} />
          <Route path="auditoria" element={<AuditPage />} />
        </Route>

        {/* Painel do restaurante (cliente) */}
        <Route path="/painel" element={<RequireAuth><PanelEntry /></RequireAuth>} />
        <Route path="/painel/:id/:section?" element={<RequireAuth><RestaurantManager mode="panel" /></RequireAuth>} />

        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
