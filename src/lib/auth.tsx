import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { friendlyError } from './data';

export interface Membership {
  restaurant_id: string;
  role: 'admin' | 'staff';
  permissions: Record<string, boolean>;
  restaurant: { id: string; name: string; slug: string; status: string };
}

interface AuthState {
  loading: boolean;
  user: User | null;
  isSuper: boolean;
  memberships: Membership[];
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  signOut(): Promise<void>;
  refresh(): Promise<void>;
}

const Ctx = createContext<AuthState>(null as never);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileUid, setProfileUid] = useState<string | null>(null);
  const [profileRevision, setProfileRevision] = useState(0);
  const [isSuper, setIsSuper] = useState(false);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const uidRef = useRef<string | null>(null);
  const authEventSeen = useRef(false);

  const uid = session?.user.id ?? null;
  uidRef.current = uid;

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active || authEventSeen.current) return;
      setProfileLoading(!!data.session?.user);
      setSession(data.session);
      setBooting(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      authEventSeen.current = true;
      setBooting(false);
      setProfileLoading(!!s?.user);
      setSession(s);
      setProfileRevision((revision) => revision + 1);
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []);

  const loadProfile = useCallback(async () => {
    const requestedUid = uid;
    if (!requestedUid) {
      setIsSuper(false);
      setMemberships([]);
      setProfileUid(null);
      setProfileLoading(false);
      return;
    }
    setProfileLoading(true);
    try {
      const [adm, mem] = await Promise.all([
        supabase.rpc('is_super_admin'),
        supabase.from('restaurant_users')
          .select('restaurant_id, role, permissions, restaurants(id, name, slug, status)')
          .eq('user_id', requestedUid).eq('active', true),
      ]);

      // Discarda respostas de uma sessão anterior se o usuário mudou durante a consulta.
      if (uidRef.current !== requestedUid) return;

      setIsSuper(adm.data === true);
      const rows = (mem.data ?? []) as unknown as (Omit<Membership, 'restaurant'> & { restaurants: Membership['restaurant'] | Membership['restaurant'][] })[];
      setMemberships(
        rows
          .map((r) => ({ ...r, restaurant: Array.isArray(r.restaurants) ? r.restaurants[0] : r.restaurants }))
          .filter((r) => r.restaurant && r.restaurant.status !== 'archived') as Membership[],
      );
      setProfileUid(requestedUid);
    } finally {
      if (uidRef.current === requestedUid) setProfileLoading(false);
    }
  }, [uid]);

  useEffect(() => { void loadProfile(); }, [loadProfile, profileRevision]);

  const value = useMemo<AuthState>(() => ({
    loading: booting || profileLoading || (!!uid && profileUid !== uid),
    user: session?.user ?? null,
    isSuper,
    memberships,
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : friendlyError(error));
    },
    async signUp(email, password) {
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) throw new Error(friendlyError(error));
      return { needsConfirmation: !data.session };
    },
    async signOut() { await supabase.auth.signOut(); },
    refresh: loadProfile,
  }), [booting, profileLoading, profileUid, uid, session, isSuper, memberships, loadProfile]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
