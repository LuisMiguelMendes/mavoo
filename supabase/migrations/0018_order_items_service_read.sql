-- The Mercado Pago Edge Functions read order lines to build checkout
-- preferences. Keep this server-side access read-only and scoped to order_items.
grant select on public.order_items to service_role;
