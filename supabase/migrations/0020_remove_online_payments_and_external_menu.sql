-- Remove Mercado Pago checkout and keep Mavoo order intake independent of payment.
-- Production was checked before this migration: payment connections, OAuth states,
-- orders, and online-payment flags were all empty.

delete from public.restaurant_features where feature_key = 'online_payments';

alter table public.restaurant_features
  drop constraint if exists restaurant_features_feature_key_check;
alter table public.restaurant_features
  add constraint restaurant_features_feature_key_check
  check (feature_key in ('menu','comanda','wifi','links','feedback','tables','custom_domain','orders'));

-- Add an external-menu choice while keeping the Mavoo link hub as the landing page.
alter table public.restaurant_settings
  add column if not exists menu_source text not null default 'mavoo',
  add column if not exists external_menu_url text;

alter table public.restaurant_settings
  drop constraint if exists restaurant_settings_menu_source_check,
  drop constraint if exists restaurant_settings_external_menu_url_check,
  drop constraint if exists restaurant_settings_menu_source_url_check;
alter table public.restaurant_settings
  add constraint restaurant_settings_menu_source_check
    check (menu_source in ('mavoo','external')),
  add constraint restaurant_settings_external_menu_url_check
    check (external_menu_url is null or external_menu_url ~* '^https://'),
  add constraint restaurant_settings_menu_source_url_check
    check ((menu_source = 'mavoo' and external_menu_url is null)
        or (menu_source = 'external' and external_menu_url is not null));

-- Replace public order RPCs before dropping the payment columns they used.
drop function if exists public.place_restaurant_order(uuid,jsonb,text,text,text,text,text,text);

create function public.place_restaurant_order(
  p_restaurant_id uuid,
  p_items jsonb,
  p_customer_name text,
  p_customer_phone text,
  p_fulfillment text default 'pickup',
  p_delivery_address text default null,
  p_table_token text default null
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, extensions, pg_temp as $$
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
  v_origin text := 'menu';
  v_note text;
  v_variation_count integer;
begin
  if p_restaurant_id is null then raise exception 'Restaurante indisponível' using errcode = '22023'; end if;
  perform 1 from public.restaurants r where r.id = p_restaurant_id and r.status = 'active' for update;
  if not found then raise exception 'Restaurante indisponível' using errcode = '22023'; end if;
  if not coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = p_restaurant_id and f.feature_key = 'orders'), false) then
    raise exception 'Pedidos desativados' using errcode = '42501';
  end if;
  if not coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = p_restaurant_id and f.feature_key = 'menu'), false) then
    raise exception 'Cardápio indisponível' using errcode = '42501';
  end if;
  if coalesce((select s.menu_source from public.restaurant_settings s where s.restaurant_id = p_restaurant_id), 'mavoo') <> 'mavoo' then
    raise exception 'Pedidos não estão disponíveis para cardápio externo' using errcode = '42501';
  end if;
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 100 then raise exception 'Nome inválido' using errcode = '22023'; end if;
  if char_length(v_phone) < 10 or char_length(v_phone) > 15 then raise exception 'Telefone inválido' using errcode = '22023'; end if;
  if v_fulfillment not in ('dine_in','pickup','delivery') then raise exception 'Tipo de pedido inválido' using errcode = '22023'; end if;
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
    table_id, table_label, origin, access_token_hash)
  values (v_order_id, v_order_number, p_restaurant_id, v_name, v_phone, v_fulfillment,
    case when v_fulfillment = 'delivery' then trim(p_delivery_address) else null end,
    v_delivery_fee,
    v_table.id, v_table.label, v_origin, encode(extensions.digest(v_secret, 'sha256'), 'hex'));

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
returns jsonb language sql stable security definer set search_path = pg_catalog, public, extensions, pg_temp as $$
  select case when o.id is null then null else jsonb_build_object(
    'order_number', o.order_number, 'status', o.status, 'updated_at', o.updated_at
  ) end
  from (select 1) seed
  left join public.orders o on o.id = p_order_id and o.access_token_hash = encode(extensions.digest(coalesce(p_access_token,''), 'sha256'), 'hex')
$$;

create or replace function public.get_public_order_options(p_restaurant_id uuid)
returns jsonb language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select case when r.status = 'active'
    and coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = r.id and f.feature_key = 'orders'), false)
    and coalesce((select f.enabled from public.restaurant_features f where f.restaurant_id = r.id and f.feature_key = 'menu'), false)
    and coalesce((select s.menu_source from public.restaurant_settings s where s.restaurant_id = r.id), 'mavoo') = 'mavoo'
    then jsonb_build_object(
      'enabled', true,
      'pickup', coalesce((select s.pickup_enabled from public.restaurant_order_settings s where s.restaurant_id = r.id), true),
      'delivery', coalesce((select s.delivery_enabled from public.restaurant_order_settings s where s.restaurant_id = r.id), false),
      'dine_in', coalesce((select s.dine_in_enabled from public.restaurant_order_settings s where s.restaurant_id = r.id), true),
      'delivery_fee_cents', coalesce((select s.delivery_fee_cents from public.restaurant_order_settings s where s.restaurant_id = r.id), 0)
    ) else jsonb_build_object('enabled', false, 'pickup', false, 'delivery', false, 'dine_in', false) end
  from public.restaurants r where r.id = p_restaurant_id
$$;

create or replace function public.set_order_status(p_order_id uuid, p_status text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_order public.orders; v_next text := p_status;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or not public.has_perm(v_order.restaurant_id, 'orders') then raise exception 'Sem permissão' using errcode = '42501'; end if;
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

drop function if exists public.acquire_mp_refresh_lock(uuid,uuid);
drop function if exists public.release_mp_refresh_lock(uuid,uuid);
drop table if exists public.restaurant_payment_connections;
drop table if exists public.mp_oauth_states;

alter table public.orders
  drop column if exists payment_method,
  drop column if exists payment_status,
  drop column if exists payment_preference_id,
  drop column if exists payment_id;

revoke all on function public.place_restaurant_order(uuid,jsonb,text,text,text,text,text) from public, anon, authenticated, service_role;
revoke all on function public.get_public_order_status(uuid,text) from public, anon, authenticated, service_role;
revoke all on function public.get_public_order_options(uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_order_status(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.place_restaurant_order(uuid,jsonb,text,text,text,text,text) to anon, authenticated;
grant execute on function public.get_public_order_status(uuid,text) to anon, authenticated;
grant execute on function public.get_public_order_options(uuid) to anon, authenticated;
grant execute on function public.set_order_status(uuid,text) to authenticated;
