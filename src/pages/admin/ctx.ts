import { createContext, useContext } from 'react';
import type { Perm, RestaurantRow } from '../../lib/types';

export interface ManagerCtx {
  restaurant: RestaurantRow;
  mode: 'super' | 'panel';
  isSuper: boolean;
  can(perm: Perm): boolean;
  reload(): void;
}
export const ManagerContext = createContext<ManagerCtx>(null as never);
export const useManager = () => useContext(ManagerContext);
