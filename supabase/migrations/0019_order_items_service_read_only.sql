-- Checkout needs to read order lines, but must not edit or delete them directly.
revoke all on table public.order_items from service_role;
grant select on table public.order_items to service_role;
