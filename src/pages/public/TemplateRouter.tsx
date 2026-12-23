import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import type { PublicData } from '../../lib/types';
import type { PublicLayoutKey } from './PublicPage';
import { resolveTemplateKey, themeForTemplate, templateStyleClass } from './templateRegistry';
import { PublicLinkHub } from './PublicLinkHub';
import { NfcScope } from './nfcKit';
import { prefersReducedMotion } from '../../lib/spring';

type Props = { data: PublicData; token: string | null; className?: string; onBack?(): void };
const layouts: Record<PublicLayoutKey, ComponentType<Props>> = {
  classic: lazy(() => import('./templates/ClassicTemplate')),
  bar: lazy(() => import('./templates/BarTemplate')),
  pizzeria: lazy(() => import('./templates/PizzeriaTemplate')),
  burger: lazy(() => import('./templates/BurgerTemplate')),
  premium: lazy(() => import('./templates/PremiumTemplate')),
};

/**
 * Seleção segura por configuração do tenant; ausente ou desconhecida usa o layout padrão.
 * Toda URL pública abre primeiro a tela inicial (estilo Linktree); o cardápio abre a partir dela,
 * ou direto quando a placa/QR aponta para o cardápio (target = 'menu').
 */
export function TemplateRouter({ data, token }: Props) {
  const [showMenu, setShowMenu] = useState(data.target === 'menu');
  useEffect(() => setShowMenu(data.target === 'menu'), [data.target]);
  const key = resolveTemplateKey(data.theme?.template_key) as PublicLayoutKey;
  const Layout = layouts[key];
  const themedData: PublicData = { ...data, theme: data.theme ? { ...themeForTemplate(data.theme, key), template_key: key } : data.theme };
  const className = templateStyleClass(key, data.theme?.visual_options);
  const menuData: PublicData = { ...themedData, target: 'menu' };
  const goTop = () => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });

  if (!showMenu) return <PublicLinkHub data={themedData} token={token} onOpenMenu={() => { setShowMenu(true); goTop(); }} />;
  return <Suspense fallback={<NfcScope theme={themedData.theme}><div className="n-loading" role="status" aria-label="Carregando cardápio"><i /></div></NfcScope>}>
    <Layout data={menuData} token={token} className={className} onBack={() => { setShowMenu(false); window.scrollTo({ top: 0 }); }} />
  </Suspense>;
}
