-- With Supabase API auto-exposure disabled, grant only the SQL operations
-- needed by signed-in application users and the server-only service_role.
-- RLS remains enabled and is the row-level boundary for authenticated users.
-- Anonymous clients continue to use the reviewed SECURITY DEFINER RPCs only.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete
  on all tables in schema public
  to authenticated, service_role;

grant usage
  on all sequences in schema public
  to authenticated, service_role;
