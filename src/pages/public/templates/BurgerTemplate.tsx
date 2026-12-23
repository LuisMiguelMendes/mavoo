import type { PublicData } from '../../../lib/types';
import { PublicPage } from '../PublicPage';

/** Layout "burger": mesmo visual NFC de todos os layouts; muda só o formato dos cards (ver templateRegistry). */
export default function BurgerTemplate({ data, token, className, onBack }: { data: PublicData; token: string | null; className?: string; onBack?(): void }) {
  return <PublicPage data={data} token={token} layout="burger" className={className} onBack={onBack} />;
}
