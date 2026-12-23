import type { Perm } from './types';

/** Regra espelhada do backend (função SQL has_perm): admin tem tudo; funcionário só o que foi concedido. */
export function memberCan(m: { role: 'admin' | 'staff'; permissions?: Record<string, boolean> } | undefined, perm: Perm): boolean {
  if (!m) return false;
  return m.role === 'admin' || m.permissions?.[perm] === true;
}
