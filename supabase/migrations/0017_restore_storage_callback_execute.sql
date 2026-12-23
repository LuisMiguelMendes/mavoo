-- Migration 0010 revokes EXECUTE on every newly created/replaced public routine.
-- The Storage RLS policies call this helper as the authenticated API role.
revoke execute on function public.can_manage_assets(text)
  from public, anon, service_role;
grant execute on function public.can_manage_assets(text)
  to authenticated;
