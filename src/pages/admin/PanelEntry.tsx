import { Link, Navigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { Loading } from '../../components/ui';

export default function PanelEntry() {
  const { loading, isSuper, memberships, user, signOut } = useAuth();
  if (loading) return <Loading />;
  if (memberships.length === 1) return <Navigate to={`/painel/${memberships[0].restaurant_id}`} replace />;
  if (memberships.length === 0 && isSuper) return <Navigate to="/admin" replace />;
  return (
    <div className="flex min-h-dvh items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-sm">
        <img src="/brand/mavoo-logo.png" alt="Mavoo" className="mb-6 h-auto w-32" />
        <h1 className="text-xl font-semibold tracking-tight">Seus estabelecimentos</h1>
        <p className="mt-1 text-sm text-neutral-500">{user?.email}</p>
        {memberships.length === 0 ? (
          <p className="mt-6 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Sua conta ainda não está vinculada a nenhum restaurante. Peça ao administrador da plataforma.</p>
        ) : (
          <ul className="mt-6 space-y-2">
            {memberships.map((m) => (
              <li key={m.restaurant_id}>
                <Link to={`/painel/${m.restaurant_id}`} className="press block rounded-xl border border-neutral-200 bg-white p-4 hover:border-neutral-300">
                  <span className="font-medium">{m.restaurant.name}</span>
                  <span className="ml-2 text-xs text-neutral-500">{m.role === 'admin' ? 'Administrador' : 'Funcionário'}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <button onClick={() => signOut()} className="mt-6 flex items-center gap-2 text-sm text-neutral-600 hover:text-neutral-900"><LogOut className="h-4 w-4" />Sair</button>
      </div>
    </div>
  );
}
