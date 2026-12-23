import { Link } from 'react-router-dom';
import { QrCode, ShieldCheck, UtensilsCrossed } from 'lucide-react';
import { useAuth } from '../../lib/auth';

export default function Landing() {
  const { user, isSuper } = useAuth();
  const dest = isSuper ? '/admin' : '/painel';
  return (
    <div className="min-h-dvh bg-neutral-950 text-white">
      <div className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-6 py-16">
        <img src="/brand/mavoo-logo-white.png" alt="Mavoo" className="mb-8 h-auto w-40" />
        <h1 className="text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
          O cardápio do seu restaurante, a um toque de distância.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-neutral-400">
          Página própria, cardápio digital, Wi-Fi e feedback — acessados por QR Code ou NFC direto da mesa.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to={user ? dest : '/login'} className="press inline-flex h-11 items-center rounded-full bg-white px-6 text-sm font-semibold text-neutral-950">
            {user ? 'Abrir meu painel' : 'Entrar'}
          </Link>
        </div>
        <ul className="mt-14 grid gap-4 text-sm text-neutral-300 sm:grid-cols-3">
          {[[QrCode, 'QR Code e NFC por mesa'], [UtensilsCrossed, 'Cardápio e comanda visual'], [ShieldCheck, 'Cada restaurante isolado']].map(([Icon, text]) => {
            const I = Icon as typeof QrCode;
            return <li key={text as string} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-4"><I className="h-5 w-5 text-neutral-400" />{text as string}</li>;
          })}
        </ul>
      </div>
    </div>
  );
}
