-- Pin the trigger's name resolution to PostgreSQL's trusted built-ins.
-- The function only assigns NEW.updated_at using pg_catalog.now().
-- This is an ACL/configuration hardening change; it does not change its behavior.
alter function public.set_updated_at()
  set search_path = pg_catalog;
