-- Pedidos online por restaurante, com criação pública validada no banco.
-- Conexões de pagamento guardam somente tokens cifrados, sem acesso às roles da API.

create extension if not exists pgcrypto with schema extensions;

alter table public.restaurant_features drop constraint restaurant_features_feature_key_check;
alter table public.restaurant_features add constraint restaurant_features_feature_key_check
  check (feature_key in ('menu','comanda','wifi','links','feedback','tables','custom_domain','orders','online_payments'));

insert into public.restaurant_features (restaurant_id, feature_key, enabled)
select id, 'orders', false from public.restaurants
on conflict (restaurant_id, feature_key) do nothing;
insert into public.restaurant_features (restaurant_id, feature_key, enabled)
select id, 'online_payments', false from public.restaurants
on conflict (restaurant_id, feature_key) do nothing;

-- Tokens OAuth do Mercado Pago ficam cifrados no servidor e sem acesso às roles da API.
create table public.restaurant_payment_connections (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  provider text not null default 'mercadopago' check (provider = 'mercadopago'),
  mp_user_id text not null,
  public_key text not null,
  encrypted_tokens text not null,
  refresh_lock_id uuid,
  refresh_lock_until timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.restaurant_payment_connections enable row level security;
revoke all on public.restaurant_payment_connections from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.restaurant_payment_connections to service_role;

create table public.mp_oauth_states (
  state text primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  is_super_admin boolean not null default false,
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  created_at timestamptz not null default now()
);
alter table public.mp_oauth_states enable row level security;
revoke all on public.mp_oauth_states from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.mp_oauth_states to service_role;

create table public.restaurant_order_settings (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  dine_in_enabled boolean not null default true,
  pickup_enabled boolean not null default true,
  delivery_enabled boolean not null default false,
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents between 0 and 10000000),
  updated_at timestamptz not null default now(),
  check (dine_in_enabled or pickup_enabled or delivery_enabled)
);
alter table public.restaurant_order_settings enable row level security;
create policy restaurant_order_settings_select on public.restaurant_order_settings for select to authenticated
  using (public.is_member(restaurant_id));
create policy restaurant_order_settings_manage on public.restaurant_order_settings for all to authenticated
  using (public.has_perm(restaurant_id, 'orders')) with check (public.has_perm(restaurant_id, 'orders'));
grant select, insert, update on public.restaurant_order_settings to authenticated;

create or replace function public.acquire_mp_refresh_lock(p_restaurant_id uuid, p_lock_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare acquired boolean := false;
begin
  update public.restaurant_payment_connections
     set refresh_lock_id = p_lock_id, refresh_lock_until = now() + interval '45 seconds'
   where restaurant_id = p_restaurant_id and (refresh_lock_until is null or refresh_lock_until < now());
  acquired := found;
  return acquired;
end $$;

create or replace function public.release_mp_refresh_lock(p_restaurant_id uuid, p_lock_id uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.restaurant_payment_connections set refresh_lock_id = null, refresh_lock_until = null
   where restaurant_id = p_restaurant_id and refresh_lock_id = p_lock_id
$$;
revoke all on function public.acquire_mp_refresh_lock(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function public.release_mp_refresh_lock(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.acquire_mp_refresh_lock(uuid,uuid) to service_role;
grant execute on function public.release_mp_refresh_lock(uuid,uuid) to service_role;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number integer not null,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  customer_phone text not null check (char_length(customer_phone) between 10 and 20),
  fulfillment text not null check (fulfillment in ('dine_in','pickup','delivery')),
  delivery_address text check (delivery_address is null or char_length(delivery_address) between 5 and 500),
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents between 0 and 10000000),
  table_id uuid,
  table_label text,
  origin text not null check (origin in ('menu','table')),
  status text not null default 'new' check (status in ('new','confirmed','preparing','ready','completed','cancelled')),
  payment_method text not null default 'in_person' check (payment_method in ('in_person','online')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','pending','paid','failed','refunded')),
  payment_preference_id text,
  payment_id text,
  total_cents integer not null default 0 check (total_cents >= 0 and total_cents <= 100000000),
  access_token_hash text not null check (access_token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (restaurant_id, order_number),
  foreign key (table_id, restaurant_id) references public.tables(id, restaurant_id) on delete set null (table_id),
  check ((fulfillment = 'dine_in' and table_id is not null) or fulfillment <> 'dine_in'),
  check ((fulfillment = 'delivery' and delivery_address is not null) or fulfillment <> 'delivery')
);
create index orders_restaurant_created_idx on public.orders (restaurant_id, created_at desc);
create index orders_restaurant_status_idx on public.orders (restaurant_id, status, created_at desc);
create trigger trg_orders_updated before update on public.orders
  for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  order_id uuid not null,
  product_id uuid,
  product_name text not null,
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  note text check (note is null or char_length(note) <= 140),
  quantity smallint not null check (quantity between 1 and 99),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  line_total_cents integer not null check (line_total_cents >= 0),
  created_at timestamptz not null default now(),
  foreign key (order_id, restaurant_id) references public.orders(id, restaurant_id) on delete cascade,
  foreign key (product_id, restaurant_id) references public.products(id, restaurant_id) on delete set null (product_id)
);
create index order_items_order_idx on public.order_items (order_id, restaurant_id);

create table public.order_status_events (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null,
  order_id uuid not null,
  from_status text,
  to_status text not null check (to_status in ('new','confirmed','preparing','ready','completed','cancelled')),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (order_id, restaurant_id) references public.orders(id, restaurant_id) on delete cascade
);
create index order_status_events_order_idx on public.order_status_events (order_id, created_at);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_events enable row level security;

create policy orders_select on public.orders for select to authenticated
  using (public.has_perm(restaurant_id, 'orders'));
create policy order_items_select on public.order_items for select to authenticated
  using (public.has_perm(restaurant_id, 'orders'));
create policy order_status_events_select on public.order_status_events for select to authenticated
  using (public.has_perm(restaurant_id, 'orders'));

grant select on public.orders, public.order_items, public.order_status_events to authenticated;
grant select, update on public.orders to service_role;
revoke all on public.orders, public.order_items, public.order_status_events from anon;
revoke insert, update, delete on public.orders, public.order_items, public.order_status_events from authenticated;

create or replace function public.place_restaurant_order(
  p_restaurant_id uuid,
  p_items jsonb,
  p_customer_name text,
  p_customer_phone text,
  p_fulfillment text default 'pickup',
  p_delivery_address text default null,
  p_table_token text default null,
  p_payment_method text default 'in_person'
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_order public.orders;
  v_order_id uuid := gen_random_uuid();
  v_secret text := encode(extensions.gen_random_bytes(32), 'hex');
  v_table public.tables;
  v_item jsonb;
  v_addon_json jsonb;
  v_product public.products;
  v_option public.product_options;
  v_product_id uuid;
  v_variation_id uuid;
  v_addon_id uuid;
  v_addons jsonb;
  v_option_snapshots jsonb;
  v_qty integer;
  v_base integer;
  v_unit integer;
  v_line integer;
  v_total bigint := 0;
  v_delivery_fee integer := 0;
  v_order_settings public.restaurant_order_settings;
  v_order_number integer;
  v_name text := nullif(trim(p_customer_name), '');
  v_phone text := regexp_replace(coalesce(p_customer_phone,''), '[^0-9]', '', 'g');
  v_fulfillment text := coalesce(p_fulfillment, 'pickup');
  v_payment_method text := coalesce(p_payment_method, 'in_person');
  v_origin text := 'menu';
  v_note text;
  v_variation_count integer;
begin
  if p_restaurant_id is null then raise exception 'Restaurante indisponível' using errcode = '22023'; end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id and r.status = 'active' for update;
  if not found then raise exception 'Restaurante indisponível' using errcode = '22023'; end if;
  if not coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = p_restaurant_id and f.feature_key = 'orders'), false) then
    raise exception 'Pedidos online desativados' using errcode = '42501';
  end if;
  if not coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = p_restaurant_id and f.feature_key = 'menu'), false) then
    raise exception 'Cardápio indisponível' using errcode = '42501';
  end if;
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 100 then raise exception 'Nome inválido' using errcode = '22023'; end if;
  if char_length(v_phone) < 10 or char_length(v_phone) > 15 then raise exception 'Telefone inválido' using errcode = '22023'; end if;
  if v_fulfillment not in ('dine_in','pickup','delivery') then raise exception 'Tipo de pedido inválido' using errcode = '22023'; end if;
  if v_payment_method not in ('in_person','online') then raise exception 'Forma de pagamento inválida' using errcode = '22023'; end if;
  if v_payment_method = 'online' and (
    not coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = p_restaurant_id and f.feature_key = 'online_payments'), false)
    or not exists (select 1 from public.restaurant_payment_connections c where c.restaurant_id = p_restaurant_id)
    or coalesce((select s.currency from public.restaurant_settings s where s.restaurant_id = p_restaurant_id), 'BRL') <> 'BRL'
  ) then raise exception 'Pagamento online indisponível' using errcode = '42501'; end if;
  if v_fulfillment = 'delivery' and char_length(trim(coalesce(p_delivery_address,''))) not between 5 and 500 then
    raise exception 'Endereço de entrega inválido' using errcode = '22023';
  end if;
  select * into v_order_settings from public.restaurant_order_settings where restaurant_id = p_restaurant_id;
  if not found then v_order_settings.dine_in_enabled := true; v_order_settings.pickup_enabled := true; v_order_settings.delivery_enabled := false; v_order_settings.delivery_fee_cents := 0; end if;
  if (v_fulfillment = 'dine_in' and not v_order_settings.dine_in_enabled)
    or (v_fulfillment = 'pickup' and not v_order_settings.pickup_enabled)
    or (v_fulfillment = 'delivery' and not v_order_settings.delivery_enabled) then
    raise exception 'Esta forma de recebimento está indisponível' using errcode = '22023';
  end if;
  if v_fulfillment = 'delivery' then v_delivery_fee := v_order_settings.delivery_fee_cents; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 40 then
    raise exception 'Itens do pedido inválidos' using errcode = '22023';
  end if;
  if p_table_token is not null then
    select t.* into v_table from public.table_access_tokens tok
      join public.tables t on t.id = tok.table_id and t.restaurant_id = tok.restaurant_id
     where tok.token = p_table_token and tok.restaurant_id = p_restaurant_id and tok.is_active and t.is_active;
    if v_table.id is null then raise exception 'Identificação da mesa inválida' using errcode = '22023'; end if;
    v_origin := 'table';
  end if;
  if v_fulfillment = 'dine_in' and v_table.id is null then raise exception 'Escaneie o QR da mesa para pedir no local' using errcode = '22023'; end if;

  select coalesce(max(o.order_number), 0) + 1 into v_order_number from public.orders o where o.restaurant_id = p_restaurant_id;
  insert into public.orders (id, order_number, restaurant_id, customer_name, customer_phone, fulfillment, delivery_address, delivery_fee_cents,
    table_id, table_label, origin, access_token_hash, payment_method, payment_status)
  values (v_order_id, v_order_number, p_restaurant_id, v_name, v_phone, v_fulfillment,
    case when v_fulfillment = 'delivery' then trim(p_delivery_address) else null end,
    v_delivery_fee,
    v_table.id, v_table.label, v_origin, encode(extensions.digest(v_secret, 'sha256'), 'hex'), v_payment_method,
    case when v_payment_method = 'online' then 'pending' else 'unpaid' end);

  for v_item in select value from jsonb_array_elements(p_items) loop
    begin v_product_id := (v_item->>'product_id')::uuid;
    exception when others then raise exception 'Produto inválido' using errcode = '22023'; end;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty not between 1 and 99 then raise exception 'Quantidade inválida' using errcode = '22023'; end if;
    select p.* into v_product from public.products p
      left join public.categories c on c.id = p.category_id and c.restaurant_id = p.restaurant_id
     where p.id = v_product_id and p.restaurant_id = p_restaurant_id and p.is_available
       and (p.category_id is null or c.is_active);
    if v_product.id is null then raise exception 'Um item não está mais disponível' using errcode = '22023'; end if;
    v_base := coalesce(v_product.promo_price_cents, v_product.price_cents);
    v_unit := v_base;
    v_option_snapshots := '[]'::jsonb;
    select count(*) into v_variation_count from public.product_options o
      where o.product_id = v_product_id and o.restaurant_id = p_restaurant_id and o.kind = 'variation' and o.is_available;
    v_variation_id := nullif(v_item->>'variation_id','')::uuid;
    if v_variation_count > 0 and v_variation_id is null then raise exception 'Escolha uma variação para %', v_product.name using errcode = '22023'; end if;
    if v_variation_id is not null then
      select o.* into v_option from public.product_options o where o.id = v_variation_id and o.product_id = v_product_id
        and o.restaurant_id = p_restaurant_id and o.kind = 'variation' and o.is_available;
      if v_option.id is null then raise exception 'Variação inválida' using errcode = '22023'; end if;
      if v_option.price_cents > 0 then v_unit := v_option.price_cents; end if;
      v_option_snapshots := v_option_snapshots || jsonb_build_array(jsonb_build_object('kind','variation','name',v_option.name,'price_cents',v_option.price_cents));
    end if;
    v_addons := coalesce(v_item->'addon_ids','[]'::jsonb);
    if jsonb_typeof(v_addons) <> 'array' or jsonb_array_length(v_addons) > 20 then raise exception 'Adicionais inválidos' using errcode = '22023'; end if;
    if (select count(*) from jsonb_array_elements(v_addons)) <> (select count(distinct value) from jsonb_array_elements(v_addons)) then
      raise exception 'Adicionais duplicados' using errcode = '22023';
    end if;
    for v_addon_json in select value from jsonb_array_elements(v_addons) loop
      begin v_addon_id := (v_addon_json #>> '{}')::uuid;
      exception when others then raise exception 'Adicional inválido' using errcode = '22023'; end;
      select o.* into v_option from public.product_options o where o.id = v_addon_id and o.product_id = v_product_id
        and o.restaurant_id = p_restaurant_id and o.kind = 'addon' and o.is_available;
      if v_option.id is null then raise exception 'Adicional inválido' using errcode = '22023'; end if;
      v_unit := v_unit + v_option.price_cents;
      v_option_snapshots := v_option_snapshots || jsonb_build_array(jsonb_build_object('kind','addon','name',v_option.name,'price_cents',v_option.price_cents));
    end loop;
    v_line := v_unit * v_qty;
    v_total := v_total + v_line;
  if v_total + v_delivery_fee > 100000000 then raise exception 'Total do pedido excede o limite' using errcode = '22023'; end if;
    v_note := nullif(left(trim(coalesce(v_item->>'note','')),140),'');
    insert into public.order_items (restaurant_id, order_id, product_id, product_name, options, note, quantity, unit_price_cents, line_total_cents)
      values (p_restaurant_id, v_order_id, v_product_id, v_product.name, v_option_snapshots, v_note, v_qty, v_unit, v_line);
  end loop;
  update public.orders set total_cents = v_total + v_delivery_fee where id = v_order_id returning * into v_order;
  insert into public.order_status_events (restaurant_id, order_id, to_status) values (p_restaurant_id, v_order_id, 'new');
  return jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'access_token', v_secret, 'total_cents', v_order.total_cents);
end $$;

create or replace function public.get_public_order_status(p_order_id uuid, p_access_token text)
returns jsonb language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select case when o.id is null then null else jsonb_build_object(
    'order_number', o.order_number, 'status', o.status, 'payment_status', o.payment_status, 'updated_at', o.updated_at
  ) end
  from (select 1) seed
  left join public.orders o on o.id = p_order_id and o.access_token_hash = encode(extensions.digest(coalesce(p_access_token,''), 'sha256'), 'hex')
$$;

create or replace function public.get_public_order_options(p_restaurant_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select case when r.status = 'active'
    and coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = r.id and f.feature_key = 'orders'), false)
    then jsonb_build_object(
      'enabled', true,
      'online_payments', coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = r.id and f.feature_key = 'online_payments'), false)
        and exists (select 1 from public.restaurant_payment_connections c where c.restaurant_id = r.id)
        and coalesce((select s.currency from public.restaurant_settings s where s.restaurant_id = r.id), 'BRL') = 'BRL',
      'pickup', coalesce((select s.pickup_enabled from public.restaurant_order_settings s where s.restaurant_id = r.id), true),
      'delivery', coalesce((select s.delivery_enabled from public.restaurant_order_settings s where s.restaurant_id = r.id), false),
      'dine_in', coalesce((select s.dine_in_enabled from public.restaurant_order_settings s where s.restaurant_id = r.id), true),
      'delivery_fee_cents', coalesce((select s.delivery_fee_cents from public.restaurant_order_settings s where s.restaurant_id = r.id), 0)
    ) else jsonb_build_object('enabled', false, 'online_payments', false, 'pickup', false, 'delivery', false, 'dine_in', false) end
  from public.restaurants r where r.id = p_restaurant_id
$$;

create or replace function public.set_order_status(p_order_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_order public.orders; v_next text := p_status;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or not public.has_perm(v_order.restaurant_id, 'orders') then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if v_order.payment_method = 'online' and v_order.payment_status <> 'paid' and v_next in ('confirmed','preparing','ready','completed') then
    raise exception 'O pagamento ainda não foi confirmado' using errcode = '42501';
  end if;
  if not (
    (v_order.status = 'new' and v_next in ('confirmed','cancelled')) or
    (v_order.status = 'confirmed' and v_next in ('preparing','cancelled')) or
    (v_order.status = 'preparing' and v_next in ('ready','cancelled')) or
    (v_order.status = 'ready' and v_next = 'completed')
  ) then raise exception 'Mudança de status inválida' using errcode = '22023'; end if;
  update public.orders set status = v_next where id = p_order_id;
  insert into public.order_status_events (restaurant_id, order_id, from_status, to_status, actor_id)
    values (v_order.restaurant_id, p_order_id, v_order.status, v_next, auth.uid());
end $$;

revoke all on function public.place_restaurant_order(uuid,jsonb,text,text,text,text,text,text) from public, anon, authenticated, service_role;
revoke all on function public.get_public_order_status(uuid,text) from public, anon, authenticated, service_role;
revoke all on function public.get_public_order_options(uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_order_status(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.place_restaurant_order(uuid,jsonb,text,text,text,text,text,text) to anon, authenticated;
grant execute on function public.get_public_order_status(uuid,text) to anon, authenticated;
grant execute on function public.get_public_order_options(uuid) to anon, authenticated;
grant execute on function public.set_order_status(uuid,text) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders') then alter publication supabase_realtime add table public.orders; end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_items') then alter publication supabase_realtime add table public.order_items; end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_status_events') then alter publication supabase_realtime add table public.order_status_events; end if;
  end if;
end $$;
