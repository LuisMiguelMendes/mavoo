-- A public link may build a local demo comanda, but only a table QR may submit an order.
-- Keep the validated order implementation private and expose a narrow table-only RPC.
alter function public.place_restaurant_order(uuid,jsonb,text,text,text,text,text)
  rename to place_restaurant_order_table_impl;

revoke all on function public.place_restaurant_order_table_impl(uuid,jsonb,text,text,text,text,text)
  from public, anon, authenticated, service_role;

create function public.place_restaurant_order(
  p_restaurant_id uuid,
  p_items jsonb,
  p_customer_name text,
  p_customer_phone text,
  p_fulfillment text default 'dine_in',
  p_delivery_address text default null,
  p_table_token text default null
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, extensions, pg_temp
as $$
begin
  if p_table_token is null or length(trim(p_table_token)) < 20 then
    raise exception 'Pedidos só podem ser enviados pelo QR de uma mesa' using errcode = '42501';
  end if;
  if p_fulfillment is distinct from 'dine_in' or p_delivery_address is not null then
    raise exception 'Pedido por QR de mesa deve ser para consumo no local' using errcode = '22023';
  end if;
  return public.place_restaurant_order_table_impl(
    p_restaurant_id, p_items, p_customer_name, p_customer_phone,
    'dine_in', null, p_table_token
  );
end
$$;

revoke all on function public.place_restaurant_order(uuid,jsonb,text,text,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.place_restaurant_order(uuid,jsonb,text,text,text,text,text)
  to anon, authenticated;
