import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <p className="text-5xl">🍽️</p>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Página não encontrada</h1>
      <p className="mt-1 text-sm text-neutral-500">O endereço pode estar incorreto ou o estabelecimento está indisponível.</p>
      <Link to="/" className="mt-6 text-sm font-medium text-neutral-900 underline">Voltar ao início</Link>
    </div>
  );
}
