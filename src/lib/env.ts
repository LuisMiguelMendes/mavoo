const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export const env = {
  supabaseUrl: clean(import.meta.env.VITE_SUPABASE_URL),
  supabaseAnonKey: clean(import.meta.env.VITE_SUPABASE_ANON_KEY),
  platformDomain: clean(import.meta.env.VITE_PLATFORM_DOMAIN)
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split(/[/?#]/, 1)[0]
    .replace(/^\.+|\.+$/g, ''),
  platformName: clean(import.meta.env.VITE_PLATFORM_NAME) || 'Cardápio Digital',
};

export const isConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);
