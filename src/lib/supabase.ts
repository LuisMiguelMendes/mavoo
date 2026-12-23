import { createClient } from '@supabase/supabase-js';
import { env } from './env';

// Somente a chave ANON (pública) é usada no frontend. A segurança vem de RLS + RPCs.
// Valores de fallback evitam exceção ao importar sem .env; o App exibe a tela de configuração.
export const supabase = createClient(env.supabaseUrl || 'http://localhost:54321', env.supabaseAnonKey || 'anon-key-ausente', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const ASSETS_BUCKET = 'restaurant-assets';
