import type { PublicData } from '../../../lib/types';
import { PublicPage } from '../PublicPage';

/** Layout "bar": mesmo visual NFC de todos os layouts; muda só o formato dos cards (ver templateRegistry). */
export default function BarTemplate({ data, token, className, onBack }: { data: PublicData; token: string | null; className?: string; onBack?(): void }) {
  return <PublicPage data={data} token={token} layout="bar" className={className} onBack={onBack} />;
}
