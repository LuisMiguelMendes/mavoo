// Física de mola e gestos (apple-design: §4 springs, §5 handoff de velocidade,
// §6 projeção de momento, §9 rubber-banding). Sem dependências.

/** Posição final projetada de um gesto que termina com a velocidade dada (px/s). Fórmula de decaimento exponencial do WWDC. */
export function project(initialVelocity: number, decelerationRate = 0.998): number {
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Resistência progressiva além do limite: quanto mais longe, menos o elemento acompanha. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface SpringHandle {
  cancel(): void;
  value(): number;
  velocity(): number;
}

export interface SpringOptions {
  from: number;
  to: number;
  /** px/s — velocidade inicial (handoff do gesto). */
  velocity?: number;
  /** Tempo de resposta em segundos (período da oscilação não amortecida). */
  response?: number;
  /** 1 = sem bounce; < 1 = overshoot. */
  damping?: number;
  onUpdate(value: number): void;
  onDone?(): void;
}

/** Mola amortecida integrada a cada frame. Parte do valor ATUAL e herda a velocidade — por isso é interrompível. */
export function springTo(o: SpringOptions): SpringHandle {
  const response = o.response ?? 0.4;
  const zeta = Math.min(o.damping ?? 1, 1);
  const w = (2 * Math.PI) / response;
  const x0 = o.from - o.to;
  const v0 = o.velocity ?? 0;
  const started = performance.now();
  let raf = 0;
  let done = false;
  let x = o.from;
  let v = v0;

  const step = (now: number) => {
    const t = Math.max(0, (now - started) / 1000);
    let offset: number;
    if (zeta === 1) {
      const c = v0 + w * x0;
      const decay = Math.exp(-w * t);
      offset = (x0 + c * t) * decay;
      v = (v0 - w * c * t) * decay;
    } else {
      const alpha = zeta * w;
      const wd = w * Math.sqrt(1 - zeta * zeta);
      const b = (v0 + alpha * x0) / wd;
      const sin = Math.sin(wd * t);
      const cos = Math.cos(wd * t);
      const q = x0 * cos + b * sin;
      const dq = -x0 * wd * sin + b * wd * cos;
      const decay = Math.exp(-alpha * t);
      offset = q * decay;
      v = (dq - alpha * q) * decay;
    }
    x = o.to + offset;
    if (Math.abs(offset) < 0.05 && Math.abs(v) < 0.5) {
      x = o.to;
      v = 0;
      done = true;
      o.onUpdate(x);
      o.onDone?.();
      return;
    }
    o.onUpdate(x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);

  return {
    cancel() { if (!done) { cancelAnimationFrame(raf); done = true; } },
    value: () => x,
    velocity: () => v,
  };
}
