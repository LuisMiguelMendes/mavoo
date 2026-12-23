import type { OpeningHours } from './hours';

export type Perm = 'menu' | 'info' | 'theme' | 'links' | 'wifi' | 'tables' | 'feedbacks' | 'metrics' | 'orders';
export const PERMS: { key: Perm; label: string }[] = [
  { key: 'menu', label: 'Cardápio, categorias e produtos' },
  { key: 'info', label: 'Informações do estabelecimento' },
  { key: 'theme', label: 'Identidade visual (logo, capa, cores)' },
  { key: 'links', label: 'Links e redes sociais' },
  { key: 'wifi', label: 'Wi-Fi' },
  { key: 'tables', label: 'Mesas e QR Codes' },
  { key: 'feedbacks', label: 'Feedbacks' },
  { key: 'metrics', label: 'Métricas de acesso' },
  { key: 'orders', label: 'Pedidos e atendimento' },
];

export type FeatureKey = 'menu' | 'comanda' | 'wifi' | 'links' | 'feedback' | 'tables' | 'custom_domain' | 'orders';
export const FEATURES: { key: FeatureKey; label: string; desc: string }[] = [
  { key: 'menu', label: 'Cardápio digital', desc: 'Categorias, produtos, destaques e comanda.' },
  { key: 'comanda', label: 'Comanda informativa', desc: 'Cliente monta a seleção e mostra ao garçom (nada é enviado).' },
  { key: 'orders', label: 'Pedidos por QR de mesa', desc: 'Pedidos enviados ao painel somente por QR vinculado a uma mesa. Links públicos permitem apenas montar uma comanda de demonstração.' },
  { key: 'links', label: 'Links e redes sociais', desc: 'Instagram, WhatsApp, TikTok, site, etc.' },
  { key: 'wifi', label: 'Wi-Fi', desc: 'Senha com botão de copiar e QR Code de conexão.' },
  { key: 'feedback', label: 'Feedback', desc: 'Avaliação no Google e formulário privado.' },
  { key: 'tables', label: 'Mesas e QR/NFC', desc: 'Mesas, códigos e origem do acesso.' },
  { key: 'custom_domain', label: 'Domínio próprio', desc: 'Permite cadastrar domínio do cliente.' },
];

export const DOMAIN_STATUS: Record<string, { label: string; tone: 'gray' | 'blue' | 'amber' | 'green' | 'red' }> = {
  pending: { label: 'Pendente', tone: 'gray' },
  awaiting_dns: { label: 'Aguardando DNS', tone: 'amber' },
  verifying: { label: 'Verificação', tone: 'blue' },
  ssl_pending: { label: 'SSL pendente', tone: 'amber' },
  active: { label: 'Ativo', tone: 'green' },
  error: { label: 'Erro', tone: 'red' },
};

export const LINK_KINDS: { key: string; label: string; placeholder: string }[] = [
  { key: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/seu_perfil' },
  { key: 'whatsapp', label: 'WhatsApp', placeholder: 'https://wa.me/5531999999999' },
  { key: 'tiktok', label: 'TikTok', placeholder: 'https://tiktok.com/@seu_perfil' },
  { key: 'website', label: 'Site', placeholder: 'https://seusite.com.br' },
  { key: 'maps', label: 'Google Maps', placeholder: 'https://maps.app.goo.gl/...' },
  { key: 'google_review', label: 'Avaliação do Google', placeholder: 'https://g.page/r/.../review' },
  { key: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/sua_pagina' },
  { key: 'youtube', label: 'YouTube', placeholder: 'https://youtube.com/@seu_canal' },
  { key: 'custom', label: 'Link personalizado', placeholder: 'https://...' },
];

export interface RestaurantRow {
  id: string; slug: string; name: string; description: string | null;
  logo_url: string | null; cover_url: string | null; favicon_url?: string | null;
  status: 'active' | 'inactive' | 'archived'; created_at: string;
}
export interface ThemeRow {
  primary_color: string; background_color: string; text_color: string; accent_color: string;
  font: 'system' | 'serif' | 'mono'; radius: 'sm' | 'md' | 'lg' | 'xl';
  google_font?: string | null;
  template_key?: string;
  visual_options?: Record<string, unknown>;
}
export interface SettingsRow {
  address: string | null; maps_url: string | null; whatsapp: string | null; google_review_url: string | null;
  timezone: string; currency: string; opening_hours: OpeningHours;
  menu_source: 'mavoo' | 'external'; external_menu_url: string | null;
}
export const DEFAULT_THEME: ThemeRow = {
  primary_color: '#ff7a3d', background_color: '#0f0e0c', text_color: '#f5efe6', accent_color: '#ff7a3d',
  font: 'system', radius: 'lg',
};

export interface PublicOption { id: string; kind: 'addon' | 'variation'; name: string; price_cents: number }
export interface PublicProduct {
  id: string; category_id: string | null; name: string; description: string | null;
  price_cents: number; promo_price_cents: number | null; ingredients: string[];
  is_available: boolean; is_featured: boolean; images: string[]; tags: string[]; options: PublicOption[];
}
export interface PublicData {
  restaurant: { id: string; slug: string; name: string; description: string | null; logo_url: string | null; cover_url: string | null; favicon_url?: string | null };
  settings: SettingsRow | null;
  theme: ThemeRow | null;
  features: Record<string, boolean>;
  links: { id: string; kind: string; label: string; url: string }[];
  wifi: { ssid: string; password: string | null; security: 'WPA' | 'WEP' | 'nopass'; hidden: boolean } | null;
  categories: { id: string; name: string; description: string | null }[];
  products: PublicProduct[];
  table: { id: string; label: string } | null;
  target: 'home' | 'menu' | 'table' | null;
}

export interface ComandaLine {
  key: string; productId: string; name: string;
  variation: { id: string; name: string } | null;
  addons: { id: string; name: string; price_cents: number }[];
  unitCents: number; qty: number;
  /** Observação livre do cliente (ex.: "sem maionese"). */
  note?: string;
}
