-- Per-item kitchen timing. Timestamps are collected only when staff marks each dish.
alter table public.order_items
  add column if not exists preparation_started_at timestamptz,
  add column if not exists ready_at timestamptz;

alter table public.order_items
  drop constraint if exists order_items_preparation_timestamps_check;
alter table public.order_items
  add constraint order_items_preparation_timestamps_check
  check (ready_at is null or (preparation_started_at is not null and ready_at >= preparation_started_at));

create or replace function public.set_order_item_preparation_status(
  p_order_item_id uuid,
  p_action text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order public.orders;
  v_item public.order_items;
begin
  select o.* into v_order
  from public.orders o
  join public.order_items oi on oi.order_id = o.id and oi.restaurant_id = o.restaurant_id
  where oi.id = p_order_item_id and public.has_perm(o.restaurant_id, 'orders')
  for update of o;
  if not found then raise exception 'Item não encontrado ou sem permissão' using errcode = '42501'; end if;

  select oi.* into v_item from public.order_items oi
  where oi.id = p_order_item_id and oi.order_id = v_order.id and oi.restaurant_id = v_order.restaurant_id
  for update;

  if v_order.status in ('completed','cancelled') then
    raise exception 'O pedido já foi encerrado' using errcode = '22023';
  end if;
  if p_action is null or p_action not in ('start','ready') then raise exception 'Ação de preparo inválida' using errcode = '22023'; end if;

  if p_action = 'start' then
    if v_item.preparation_started_at is null then
      if v_order.status = 'new' then raise exception 'Confirme o pedido antes de iniciar o preparo' using errcode = '22023'; end if;
      if v_order.status = 'confirmed' then
        perform public.set_order_status(v_order.id, 'preparing');
        v_order.status := 'preparing';
      end if;
      update public.order_items set preparation_started_at = now() where id = v_item.id returning * into v_item;
    end if;
  else
    if v_item.preparation_started_at is null then raise exception 'Inicie o preparo deste prato primeiro' using errcode = '22023'; end if;
    if v_item.ready_at is null then
      update public.order_items set ready_at = now() where id = v_item.id returning * into v_item;
    end if;
  end if;

  return jsonb_build_object(
    'order_id', v_order.id,
    'order_status', v_order.status,
    'item_id', v_item.id,
    'preparation_started_at', v_item.preparation_started_at,
    'ready_at', v_item.ready_at,
    'preparation_seconds', case when v_item.ready_at is null then null else greatest(0, floor(extract(epoch from (v_item.ready_at - v_item.preparation_started_at)))::integer) end
  );
end
$$;

revoke all on function public.set_order_item_preparation_status(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.set_order_item_preparation_status(uuid,text) to authenticated;
