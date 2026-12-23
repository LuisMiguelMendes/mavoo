import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Layers, LogOut, ScrollText, Store } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { cn } from '../../lib/utils';

const NAV = [
  { to: '/admin', end: true, label: 'Dashboard', icon: LayoutDashboard },
  { to: '/admin/restaurantes', end: false, label: 'Restaurantes', icon: Store },
  { to: '/admin/layouts', end: false, label: 'Layouts', icon: Layers },
  { to: '/admin/auditoria', end: false, label: 'Auditoria', icon: ScrollText },
];

export default function AdminLayout() {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  return (
    <div className="admin-shell super-admin-shell min-h-dvh md:flex">
      <aside className="glass-chrome super-admin-sidebar z-20 border-b md:sticky md:top-3 md:ml-3 md:mt-3 md:h-[calc(100dvh-24px)] md:w-[252px] md:shrink-0 md:border-b-0">
        <div className="flex items-center justify-between px-4 py-3 md:block md:px-5 md:py-6">
          <div>
            <img src="/brand/mavoo-logo-white.png" alt="Mavoo" className="h-auto w-28" />
            <p className="mt-1 text-xs text-white/55">Administração da plataforma</p>
          </div>
        </div>
        <p className="super-admin-nav-label hidden px-5 pb-2 pt-3 md:block">Plataforma</p>
        <nav className="super-admin-nav flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:px-3 md:pb-0" aria-label="Principal">
          {NAV.map(({ to, end, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cn('press flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium',
                isActive ? 'super-admin-nav-active' : 'super-admin-nav-idle')}>
              <Icon className="h-4 w-4" />{label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden px-4 pt-8 md:absolute md:bottom-4 md:block md:w-full md:pr-8">
          <p className="truncate text-xs text-white/55">{user?.email}</p>
          <button onClick={async () => { await signOut(); nav('/login'); }} className="press mt-2 flex items-center gap-2 rounded-lg px-1 py-2 text-sm text-white/75 hover:text-white">
            <LogOut className="h-4 w-4" />Sair
          </button>
        </div>
      </aside>
      <main className="super-admin-main min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8 xl:px-12 xl:py-10">
        <div key={location.pathname} className="mx-auto max-w-[1480px] screen-arrive"><Outlet /></div>
        <div className="mt-10 md:hidden">
          <button onClick={async () => { await signOut(); nav('/login'); }} className="super-admin-mobile-signout flex items-center gap-2 text-sm"><LogOut className="h-4 w-4" />Sair</button>
        </div>
      </main>
    </div>
  );
}
