-- Least-privilege EXECUTE grants for the 17 reviewed SECURITY DEFINER functions.
-- Idempotent: REVOKE/GRANT can be safely rerun. This migration changes no
-- function bodies, policies, triggers, tables, Storage configuration, or data.
--
-- The remote catalog showed postgres owns all 17 functions. PostgreSQL's
-- built-in PUBLIC EXECUTE default is global: a per-schema default-privilege
-- REVOKE in public cannot cancel that global default. Changing it for postgres
-- would affect new functions in every schema owned by postgres, so this file
-- deliberately does not make that cross-schema change. A dedicated migration
-- owner for public objects is required to scope future-function defaults safely.

-- Public menu/visitor RPCs: keep these reachable by anonymous and signed-in
-- visitors, but do not leave EXECUTE inherited by every role via PUBLIC.
revoke execute on function public.get_public_restaurant(text, text, text)
  from public, service_role;
revoke execute on function public.submit_feedback(uuid, integer, text, text, text)
  from public, service_role;
revoke execute on function public.track_page_view(uuid, text, text, text)
  from public, service_role;
grant execute on function public.get_public_restaurant(text, text, text)
  to anon, authenticated;
grant execute on function public.submit_feedback(uuid, integer, text, text, text)
  to anon, authenticated;
grant execute on function public.track_page_view(uuid, text, text, text)
  to anon, authenticated;

-- Authorization helpers: needed by authenticated RLS policies and the Storage
-- write policies. Keep authenticated access; remove anonymous/PUBLIC exposure.
revoke execute on function public.can_manage_assets(text)
  from public, anon, service_role;
revoke execute on function public.has_perm(uuid, text)
  from public, anon, service_role;
revoke execute on function public.is_member(uuid)
  from public, anon, service_role;
revoke execute on function public.is_super_admin()
  from public, anon, service_role;
grant execute on function public.can_manage_assets(text) to authenticated;
grant execute on function public.has_perm(uuid, text) to authenticated;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_super_admin() to authenticated;

-- Authenticated administrative RPCs keep their current role grant. Their
-- function bodies perform the superadmin checks; anon/service_role do not need
-- EXECUTE for the application flows reviewed.
revoke execute on function public.add_restaurant_user(uuid, text, text, jsonb)
  from public, anon, service_role;
revoke execute on function public.create_restaurant(text, text, text, integer)
  from public, anon, service_role;
revoke execute on function public.list_audit_logs(uuid, integer)
  from public, anon, service_role;
revoke execute on function public.list_restaurant_users(uuid)
  from public, anon, service_role;
revoke execute on function public.platform_metrics()
  from public, anon, service_role;
revoke execute on function public.restaurant_metrics(uuid)
  from public, anon, service_role;
grant execute on function public.add_restaurant_user(uuid, text, text, jsonb)
  to authenticated;
grant execute on function public.create_restaurant(text, text, text, integer)
  to authenticated;
grant execute on function public.list_audit_logs(uuid, integer)
  to authenticated;
grant execute on function public.list_restaurant_users(uuid)
  to authenticated;
grant execute on function public.platform_metrics() to authenticated;
grant execute on function public.restaurant_metrics(uuid) to authenticated;

-- Trigger/event-trigger entry points: existing triggers invoke these without
-- API clients needing function EXECUTE. Do not grant them to API roles.
revoke execute on function public.audit_trigger()
  from public, anon, authenticated, service_role;
revoke execute on function public.protect_restaurant_columns()
  from public, anon, authenticated, service_role;
revoke execute on function public.protect_restaurant_theme_template()
  from public, anon, authenticated, service_role;
-- This helper exists in the hosted project but is not created by the local
-- migrations. Revoke it when present without making a clean local bootstrap
-- depend on a platform-provided function.
do $migration$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated, service_role';
  end if;
end;
$migration$;
