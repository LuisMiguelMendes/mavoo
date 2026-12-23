-- ════════════════════════════════════════════════════════════════
-- 0001 — Schema multi-tenant (restaurantes, cardápio, mesas, domínios…)
-- Todas as tabelas de negócio possuem restaurant_id. Integridade entre
-- tenants é garantida por FKs compostas (id, restaurant_id).
-- ════════════════════════════════════════════════════════════════

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- ── Restaurantes ────────────────────────────────────────────────
create table public.restaurants (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique
              check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$')
              check (slug not in ('www','app','admin','api','painel','login','r','t','assets')),
  name        text not null check (char_length(name) between 2 and 120),
  description text check (char_length(description) <= 1000),
  logo_url    text check (logo_url is null or logo_url ~* '^https?://'),
  cover_url   text check (cover_url is null or cover_url ~* '^https?://'),
  status      text not null default 'active' check (status in ('active','inactive','archived')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_restaurants_updated before update on public.restaurants
  for each row execute function public.set_updated_at();
create index restaurants_status_idx on public.restaurants (status);

create table public.restaurant_settings (
  restaurant_id     uuid primary key references public.restaurants(id) on delete cascade,
  address           text check (char_length(address) <= 300),
  maps_url          text check (maps_url is null or maps_url ~* '^https?://'),
  whatsapp          text check (whatsapp is null or whatsapp ~ '^[0-9]{10,15}$'),
  google_review_url text check (google_review_url is null or google_review_url ~* '^https?://'),
  timezone          text not null default 'America/Sao_Paulo',
  currency          text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  opening_hours     jsonb not null default '{}'::jsonb check (jsonb_typeof(opening_hours) = 'object'),
  updated_at        timestamptz not null default now()
);
create trigger trg_settings_updated before update on public.restaurant_settings
  for each row execute function public.set_updated_at();

create table public.restaurant_themes (
  restaurant_id    uuid primary key references public.restaurants(id) on delete cascade,
  primary_color    text not null default '#111827' check (primary_color    ~* '^#[0-9a-f]{6}$'),
  background_color text not null default '#ffffff' check (background_color ~* '^#[0-9a-f]{6}$'),
  text_color       text not null default '#111827' check (text_color       ~* '^#[0-9a-f]{6}$'),
  accent_color     text not null default '#f59e0b' check (accent_color     ~* '^#[0-9a-f]{6}$'),
  font             text not null default 'system' check (font in ('system','serif','mono')),
  radius           text not null default 'lg' check (radius in ('sm','md','lg','xl')),
  updated_at       timestamptz not null default now()
);
create trigger trg_themes_updated before update on public.restaurant_themes
  for each row execute function public.set_updated_at();

create table public.restaurant_features (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  feature_key   text not null check (feature_key in ('menu','comanda','wifi','links','feedback','tables','custom_domain')),
  enabled       boolean not null default true,
  primary key (restaurant_id, feature_key)
);

-- ── Usuários e permissões ───────────────────────────────────────
create table public.admin_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.restaurant_users (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  role          text not null default 'staff' check (role in ('admin','staff')),
  permissions   jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (restaurant_id, user_id)
);
create index restaurant_users_user_idx on public.restaurant_users (user_id);

-- ── Domínios ────────────────────────────────────────────────────
create table public.restaurant_domains (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants(id) on delete cascade,
  domain            text not null unique
                    check (domain = lower(domain))
                    check (domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$'),
  kind              text not null default 'custom' check (kind in ('subdomain','custom')),
  status            text not null default 'pending'
                    check (status in ('pending','awaiting_dns','verifying','ssl_pending','active','error')),
  is_primary        boolean not null default false,
  verification_info jsonb,
  error_message     text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger trg_domains_updated before update on public.restaurant_domains
  for each row execute function public.set_updated_at();
create index restaurant_domains_rest_idx on public.restaurant_domains (restaurant_id);
create unique index restaurant_domains_one_primary on public.restaurant_domains (restaurant_id) where is_primary;

-- ── Cardápio ────────────────────────────────────────────────────
create table public.categories (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 80),
  description   text check (char_length(description) <= 300),
  position      integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (id, restaurant_id)
);
create index categories_rest_idx on public.categories (restaurant_id, position);

create table public.products (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants(id) on delete cascade,
  category_id       uuid,
  name              text not null check (char_length(name) between 1 and 120),
  description       text check (char_length(description) <= 1000),
  price_cents       integer not null check (price_cents >= 0 and price_cents <= 100000000),
  promo_price_cents integer check (promo_price_cents is null or (promo_price_cents >= 0 and promo_price_cents < price_cents)),
  ingredients       text[] not null default '{}',
  is_available      boolean not null default true,
  is_featured       boolean not null default false,
  position          integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (category_id, restaurant_id) references public.categories (id, restaurant_id)
    on delete set null (category_id)
);
create trigger trg_products_updated before update on public.products
  for each row execute function public.set_updated_at();
create index products_rest_idx on public.products (restaurant_id, category_id, position);
create index products_featured_idx on public.products (restaurant_id) where is_featured;

create table public.product_images (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  product_id    uuid not null,
  url           text not null check (url ~* '^https?://'),
  position      integer not null default 0,
  foreign key (product_id, restaurant_id) references public.products (id, restaurant_id) on delete cascade
);
create index product_images_product_idx on public.product_images (product_id, position);

create table public.product_tags (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  product_id    uuid not null,
  label         text not null check (char_length(label) between 1 and 24),
  foreign key (product_id, restaurant_id) references public.products (id, restaurant_id) on delete cascade,
  unique (product_id, label)
);

-- Adicionais (somam ao preço) e variações (substituem o preço base)
create table public.product_options (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  product_id    uuid not null,
  kind          text not null check (kind in ('addon','variation')),
  name          text not null check (char_length(name) between 1 and 80),
  price_cents   integer not null default 0 check (price_cents >= 0 and price_cents <= 100000000),
  is_available  boolean not null default true,
  position      integer not null default 0,
  foreign key (product_id, restaurant_id) references public.products (id, restaurant_id) on delete cascade
);
create index product_options_product_idx on public.product_options (product_id, position);

-- ── Links, Wi-Fi ────────────────────────────────────────────────
create table public.restaurant_links (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind          text not null default 'custom'
                check (kind in ('instagram','whatsapp','tiktok','website','maps','google_review','facebook','youtube','custom')),
  label         text not null check (char_length(label) between 1 and 60),
  url           text not null check (url ~* '^https?://' and char_length(url) <= 500),
  position      integer not null default 0,
  is_active     boolean not null default true
);
create index restaurant_links_rest_idx on public.restaurant_links (restaurant_id, position);

create table public.wifi_settings (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  ssid          text not null check (char_length(ssid) between 1 and 32),
  password      text check (char_length(password) <= 63),
  security      text not null default 'WPA' check (security in ('WPA','WEP','nopass')),
  hidden        boolean not null default false,
  enabled       boolean not null default true,
  updated_at    timestamptz not null default now()
);
create trigger trg_wifi_updated before update on public.wifi_settings
  for each row execute function public.set_updated_at();

-- ── Mesas, NFC e QR ─────────────────────────────────────────────
create table public.tables (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  label         text not null check (char_length(label) between 1 and 40),
  nfc_uid       text check (nfc_uid is null or char_length(nfc_uid) <= 64),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (restaurant_id, label)
);

-- Token aleatório (122 bits) — impossível de adivinhar/falsificar por incremento.
create table public.table_access_tokens (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id      uuid,
  token         text not null unique default replace(gen_random_uuid()::text, '-', ''),
  target        text not null default 'table' check (target in ('home','menu','table')),
  label         text check (char_length(label) <= 60),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  check (target <> 'table' or table_id is not null),
  foreign key (table_id, restaurant_id) references public.tables (id, restaurant_id) on delete cascade
);
create index table_tokens_rest_idx on public.table_access_tokens (restaurant_id);
create index table_tokens_table_idx on public.table_access_tokens (table_id);

-- ── Feedback e métricas ─────────────────────────────────────────
create table public.feedbacks (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id      uuid,
  rating        smallint not null check (rating between 1 and 5),
  comment       text check (char_length(comment) <= 1000),
  contact       text check (char_length(contact) <= 160),
  is_read       boolean not null default false,
  created_at    timestamptz not null default now(),
  foreign key (table_id, restaurant_id) references public.tables (id, restaurant_id) on delete set null (table_id)
);
create index feedbacks_rest_idx on public.feedbacks (restaurant_id, created_at desc);

create table public.page_views (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id      uuid,
  path          text check (char_length(path) <= 200),
  source        text not null default 'direct' check (source in ('direct','qr','nfc')),
  created_at    timestamptz not null default now()
);
create index page_views_rest_idx on public.page_views (restaurant_id, created_at desc);
create index page_views_created_idx on public.page_views (created_at desc);

-- ── Assinaturas e auditoria ─────────────────────────────────────
create table public.subscriptions (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null unique references public.restaurants(id) on delete cascade,
  plan          text not null default 'basic' check (char_length(plan) between 1 and 40),
  price_cents   integer not null default 0 check (price_cents >= 0),
  status        text not null default 'trial' check (status in ('trial','active','past_due','canceled')),
  billing_day   smallint check (billing_day between 1 and 28),
  next_due_date date,
  notes         text check (char_length(notes) <= 1000),
  updated_at    timestamptz not null default now()
);
create trigger trg_subs_updated before update on public.subscriptions
  for each row execute function public.set_updated_at();

create table public.audit_logs (
  id            bigint generated always as identity primary key,
  restaurant_id uuid,            -- sem FK: o histórico sobrevive à exclusão
  actor_id      uuid,
  action        text not null,
  table_name    text not null,
  record_id     text,
  changes       jsonb,
  created_at    timestamptz not null default now()
);
create index audit_logs_rest_idx on public.audit_logs (restaurant_id, created_at desc);
create index audit_logs_created_idx on public.audit_logs (created_at desc);

-- ── Trigger de auditoria ────────────────────────────────────────
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare rec jsonb; old_rec jsonb; rid uuid;
begin
  rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  rec := rec - 'password';   -- nunca registrar senha de Wi-Fi
  rid := case when tg_table_name = 'restaurants' then (rec->>'id')::uuid
              else nullif(rec->>'restaurant_id','')::uuid end;
  insert into public.audit_logs (restaurant_id, actor_id, action, table_name, record_id, changes)
  values (
    rid, auth.uid(), tg_op, tg_table_name,
    coalesce(rec->>'id', rec->>'restaurant_id', rec->>'user_id'),
    case when tg_op = 'UPDATE'
         then jsonb_build_object('old', to_jsonb(old) - 'password', 'new', rec)
         else rec end
  );
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'restaurants','restaurant_settings','restaurant_themes','restaurant_features',
    'restaurant_users','restaurant_domains','categories','products','product_options',
    'restaurant_links','wifi_settings','tables','table_access_tokens','subscriptions','admin_users'
  ] loop
    execute format(
      'create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
         for each row execute function public.audit_trigger()', t);
  end loop;
end $$;
