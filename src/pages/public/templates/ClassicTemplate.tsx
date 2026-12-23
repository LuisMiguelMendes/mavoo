import type { PublicData } from '../../../lib/types';
import { PublicPage } from '../PublicPage';

/** Layout "classic": mesmo visual NFC de todos os layouts; muda só o formato dos cards (ver templateRegistry). */
export default function ClassicTemplate({ data, token, className, onBack }: { data: PublicData; token: string | null; className?: string; onBack?(): void }) {
  return <PublicPage data={data} token={token} layout="classic" className={className} onBack={onBack} />;
}
