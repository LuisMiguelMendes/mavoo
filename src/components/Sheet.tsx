import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { prefersReducedMotion, project, rubberband, springTo, type SpringHandle } from '../lib/spring';
import { I } from '../pages/public/nfcKit';

/**
 * Gaveta fluida no estilo do TemplateRestaurante (apple-design):
 *  • 1:1 com o dedo, respeitando o ponto onde o usuário agarrou (§2)
 *  • sempre interrompível: a mola parte da posição ATUAL e herda a velocidade (§3, §5)
 *  • fecha/abre pela posição PROJETADA do gesto, não pelo ponto de soltura (§6)
 *  • rubber-band ao puxar para cima (§9)
 *  • damping 1.0 ao abrir/fechar; ~0.8 (bounce) só quando o gesto tinha momento (§4)
 *  • movimento só em transform/opacity (§11); prefers-reduced-motion → sem deslocamento animado (§14)
 * Deve ser renderizada dentro de NfcScope (herda as variáveis do tema).
 */
export function Sheet({ open, onClose, title, children, footer }: {
  open: boolean; onClose(): void; title: string; children: ReactNode; footer?: ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const y = useRef(0);
  const travel = useRef(600);
  const spring = useRef<SpringHandle | null>(null);
  const shown = useRef(false);
  const closeVelocity = useRef(0);
  const lastFocus = useRef<HTMLElement | null>(null);
  const drag = useRef<{ startY: number; origin: number; hist: { y: number; t: number }[] } | null>(null);

  const measure = () => {
    travel.current = panel.current?.getBoundingClientRect().height ?? 600;
    return travel.current;
  };

  const apply = (v: number) => {
    y.current = v;
    if (panel.current) panel.current.style.transform = `translate3d(0, ${v}px, 0)`;
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, Math.min(1, 1 - v / travel.current)));
  };

  const run = (to: number, velocity: number, damping: number, done?: () => void) => {
    spring.current?.cancel();
    if (prefersReducedMotion()) { apply(to); done?.(); return; }
    const response = window.matchMedia('(max-width: 700px)').matches ? 0.18 : 0.3;
    spring.current = springTo({ from: y.current, to, velocity, response, damping, onUpdate: apply, onDone: done });
  };

  useEffect(() => { if (open) setMounted(true); }, [open]);

  useLayoutEffect(() => {
    if (!mounted) return;
    if (open) {
      if (!shown.current) {
        lastFocus.current = document.activeElement as HTMLElement | null;
        apply(measure());
        shown.current = true;
        panel.current?.focus({ preventScroll: true });
      }
      run(0, 0, 1);
    } else {
      const v = closeVelocity.current;
      closeVelocity.current = 0;
      run(measure(), v, v > 600 ? 0.9 : 1, () => {
        shown.current = false; setMounted(false);
        lastFocus.current?.focus?.({ preventScroll: true }); lastFocus.current = null;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted]);

  useEffect(() => () => spring.current?.cancel(), []);

  useEffect(() => {
    if (!mounted) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [mounted]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    spring.current?.cancel(); // agarrar a gaveta em movimento a interrompe imediatamente
    drag.current = { startY: e.clientY, origin: y.current, hist: [{ y: e.clientY, t: e.timeStamp }] };
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const raw = d.origin + (e.clientY - d.startY);
    apply(raw < 0 ? -rubberband(-raw, travel.current) : raw);
    d.hist.push({ y: e.clientY, t: e.timeStamp });
    if (d.hist.length > 6) d.hist.shift();
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const a = d.hist[0], b = d.hist[d.hist.length - 1];
    const dt = (b.t - a.t) / 1000;
    const vel = dt > 0.001 && e.timeStamp - b.t < 100 ? (b.y - a.y) / dt : 0;
    const projected = y.current + project(vel);
    if (projected > travel.current * 0.5) {
      closeVelocity.current = vel;
      onClose();
    } else {
      run(0, vel, Math.abs(vel) > 300 ? 0.8 : 1);
    }
  };

  if (!mounted) return null;
  return (
    <div className="n-layer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div ref={scrim} className="n-scrim" style={{ opacity: 0 }} onClick={onClose} />
      <div ref={panel} tabIndex={-1} className="n-sheet" style={{ transform: 'translate3d(0, 100%, 0)' }}>
        <div className="n-grab" aria-hidden onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
        <button type="button" className="n-sheet-x" onClick={onClose} aria-label="Fechar">{I.close}</button>
        <div className="n-sheet-body">
          <h2 id={titleId} className="n-sheet-title">{title}</h2>
          {children}
        </div>
        {footer && <div className="n-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}
