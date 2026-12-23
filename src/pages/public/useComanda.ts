import { useCallback, useEffect, useState } from 'react';
import { addLine, parseStored, removeLine, setQty, subtotal, totalItems } from '../../lib/comanda';
import type { ComandaLine } from '../../lib/types';

const key = (restaurantId: string) => `comanda:${restaurantId}`;

/**
 * Comanda INFORMATIVA: vive apenas no aparelho do cliente (localStorage, com try/catch para
 * modo privado). Nada é enviado a nenhum servidor — serve para mostrar ao garçom.
 */
export function useComanda(restaurantId: string) {
  const [lines, setLines] = useState<ComandaLine[]>(() => {
    try { return parseStored(localStorage.getItem(key(restaurantId))); } catch { return []; }
  });

  useEffect(() => {
    try { localStorage.setItem(key(restaurantId), JSON.stringify(lines)); } catch { /* armazenamento indisponível: segue em memória */ }
  }, [lines, restaurantId]);

  return {
    lines,
    count: totalItems(lines),
    subtotal: subtotal(lines),
    add: useCallback((l: ComandaLine) => setLines((s) => addLine(s, l)), []),
    remove: useCallback((k: string) => setLines((s) => removeLine(s, k)), []),
    setQty: useCallback((k: string, q: number) => setLines((s) => setQty(s, k, q)), []),
    clear: useCallback(() => setLines([]), []),
  };
}
