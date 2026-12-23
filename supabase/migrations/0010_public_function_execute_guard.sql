-- Keep new functions in the exposed public schema closed by default without
-- changing PostgreSQL defaults for objects in other schemas. API functions
-- must receive explicit EXECUTE grants after they are created.
--
-- This is schema-scoped because PostgreSQL per-schema default ACLs cannot
-- revoke the built-in global PUBLIC EXECUTE grant. The event trigger applies
-- the revoke only to routines created in public.

do $migration$
begin
  if current_user <> 'postgres' then
    raise exception 'This migration must run as postgres to install the public routine ACL guard';
  end if;
  if to_regnamespace('private_restaurant_saas') is null then
    raise exception 'Migration 0007 must create private_restaurant_saas before this migration';
  end if;
end;
$migration$;

create or replace function private_restaurant_saas.revoke_api_execute_on_public_routines()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  created_routine record;
begin
  for created_routine in
    select command.objid::regprocedure as routine_identity
      from pg_catalog.pg_event_trigger_ddl_commands() as command
     where command.classid = 'pg_catalog.pg_proc'::regclass
       and command.objid <> 0
       and command.schema_name = 'public'
  loop
    execute pg_catalog.format(
      'revoke execute on function %s from public, anon, authenticated, service_role',
      created_routine.routine_identity
    );
  end loop;
end;
$function$;

revoke all on function private_restaurant_saas.revoke_api_execute_on_public_routines()
  from public, anon, authenticated, service_role;

do $migration$
begin
  if not exists (
    select 1 from pg_catalog.pg_event_trigger
     where evtname = 'public_routine_execute_guard'
  ) then
    execute $ddl$
      create event trigger public_routine_execute_guard
      on ddl_command_end
      when tag in ('CREATE FUNCTION', 'CREATE AGGREGATE')
      execute function private_restaurant_saas.revoke_api_execute_on_public_routines()
    $ddl$;
  end if;
end;
$migration$;
