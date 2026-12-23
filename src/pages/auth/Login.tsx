import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { Button, Field, Input, useAction } from '../../components/ui';

export default function Login() {
  const { user, loading, isSuper, memberships, signIn, signUp, signOut } = useAuth();
  const nav = useNavigate();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const { run, busy } = useAction();

  useEffect(() => {
    if (loading || !user) return;
    if (isSuper) nav('/admin', { replace: true });
    else if (memberships.length) nav('/painel', { replace: true });
  }, [loading, user, isSuper, memberships, nav]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setInfo(null);
    if (password.length < 8) return void run(async () => { throw new Error('A senha deve ter pelo menos 8 caracteres.'); });
    if (mode === 'in') await run(() => signIn(email, password));
    else {
      const r = await run(() => signUp(email, password));
      if (r) setInfo(r.needsConfirmation
        ? 'Conta criada! Confirme seu e-mail (se a confirmação estiver ativa) e peça ao administrador da plataforma para vincular a conta ao seu restaurante.'
        : 'Conta criada! Peça ao administrador da plataforma para vincular a conta ao seu restaurante.');
    }
  };

  const noAccess = !!user && !loading && !isSuper && memberships.length === 0;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 flex justify-center" aria-label="Mavoo início"><img src="/brand/mavoo-logo.png" alt="Mavoo" className="h-auto w-36" /></Link>
        <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">{mode === 'in' ? 'Entrar' : 'Criar conta'}</h1>
          <p className="mt-1 text-sm text-neutral-500">{mode === 'in' ? 'Acesse o painel do seu restaurante.' : 'Depois, o administrador vincula a conta ao seu restaurante.'}</p>

          {noAccess ? (
            <div className="mt-5 space-y-3 text-sm">
              <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
                Sua conta <b>{user?.email}</b> ainda não está vinculada a nenhum restaurante. Peça ao administrador da plataforma.
              </p>
              <Button variant="secondary" className="w-full" onClick={() => signOut()}>Sair</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-5 space-y-4">
              <Field label="E-mail"><Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
              <Field label="Senha" hint={mode === 'up' ? 'Mínimo de 8 caracteres.' : undefined}>
                <Input type="password" required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Button type="submit" className="w-full" loading={busy}>{mode === 'in' ? 'Entrar' : 'Criar conta'}</Button>
              {info && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{info}</p>}
            </form>
          )}
        </div>
        {!noAccess && (
          <button className="mt-4 block w-full text-center text-sm text-neutral-500 hover:text-neutral-900"
            onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setInfo(null); }}>
            {mode === 'in' ? 'Ainda não tem conta? Criar conta' : 'Já tem conta? Entrar'}
          </button>
        )}
      </div>
    </div>
  );
}
