-- Rate limit only the public page-view RPC at the PostgREST pre-request stage.
-- The counter is global per source IP, not scoped by a client-supplied tenant ID.

-- Supabase documents installing pg_cron in pg_catalog. The extension creates
-- its job objects in the separate `cron` schema.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron is already installed';
  elsif exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension pg_cron with schema pg_catalog';
  else
    raise exception 'Required extension pg_cron is not available on this PostgreSQL instance';
  end if;
end
$$;

-- Ensure the documented Supabase permissions for the postgres role. The
-- extension grants EXECUTE on cron.schedule; postgres needs schema USAGE to
-- resolve it. Do not grant cron access to anon/authenticated/service_role.
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- Fail early if the extension is in an unexpected schema or the migration
-- role cannot create the named cleanup job.
do $$
begin
  if current_user <> 'postgres' then
    raise exception 'This migration must run as postgres so the cleanup job is owned by postgres';
  end if;

  if not exists (
    select 1
      from pg_extension e
      join pg_namespace n on n.oid = e.extnamespace
     where e.extname = 'pg_cron'
       and n.nspname = 'pg_catalog'
  ) then
    raise exception 'pg_cron must be installed in pg_catalog';
  end if;

  if to_regnamespace('cron') is null then
    raise exception 'pg_cron did not create the required cron schema';
  end if;

  if to_regprocedure('cron.schedule(text,text,text)') is null
     or not has_schema_privilege('postgres', 'cron', 'USAGE')
     or not has_function_privilege('postgres', 'cron.schedule(text,text,text)', 'EXECUTE') then
    raise exception 'postgres lacks the cron schema/function permissions required to schedule cleanup';
  end if;
end
$$;

create schema if not exists private_restaurant_saas;
revoke all on schema private_restaurant_saas
  from public, anon, authenticated, service_role, authenticator;

create table if not exists private_restaurant_saas.page_view_requests (
  client_ip inet not null,
  requested_at timestamptz not null
);

-- The first index supports the per-IP rolling-window lookup. The second
-- supports scheduled global retention cleanup.
create index if not exists page_view_requests_ip_time_idx
  on private_restaurant_saas.page_view_requests (client_ip, requested_at desc);
create index if not exists page_view_requests_time_idx
  on private_restaurant_saas.page_view_requests (requested_at);

alter table private_restaurant_saas.page_view_requests enable row level security;
revoke all on table private_restaurant_saas.page_view_requests
  from public, anon, authenticated, service_role, authenticator;

create or replace function public.enforce_page_view_rate_limit()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_method text := current_setting('request.method', true);
  v_path text := current_setting('request.path', true);
  v_headers jsonb;
  v_ip inet;
  v_ip_text text;
  v_now timestamptz;
  v_count bigint;
begin
  -- PostgREST invokes this hook for all Data API requests. Ignore all but the
  -- one write endpoint whose analytics side effect is being rate limited.
  if v_method is distinct from 'POST'
     or regexp_replace(coalesce(v_path, ''), '^/+', '') <> 'rpc/track_page_view' then
    return;
  end if;

  begin
    v_headers := coalesce(
      nullif(current_setting('request.headers', true), '')::jsonb,
      '{}'::jsonb
    );
    -- Supabase's pre-request example uses this edge header. PostgreSQL cannot
    -- prove that the value was rewritten by Cloudflare; production safety
    -- depends on requests reaching this API only through Supabase's managed
    -- Cloudflare ingress. Verify with a forged-header request before relying
    -- on IP identity for abuse prevention.
    v_ip_text := nullif(v_headers ->> 'cf-connecting-ip', '');
    if v_ip_text is null then
      raise sqlstate 'PGRST'
        using message = jsonb_build_object(
                'code', 'PGRST',
                'message', 'A trusted client IP is required'
              )::text,
              detail = '{"status":400,"status_text":"Bad Request","headers":{}}';
    end if;
    v_ip := v_ip_text::inet;
  exception
    when invalid_text_representation then
      raise sqlstate 'PGRST'
        using message = jsonb_build_object(
                'code', 'PGRST',
                'message', 'The client IP header is invalid'
              )::text,
              detail = '{"status":400,"status_text":"Bad Request","headers":{}}';
  end;

  -- Accept a single host address, not a CIDR range. This also rejects a
  -- syntactically valid inet value that is not a complete host address.
 if (
  (pg_catalog.family(v_ip) = 4 and pg_catalog.masklen(v_ip) <> 32)
  or
  (pg_catalog.family(v_ip) = 6 and pg_catalog.masklen(v_ip) <> 128)
) then
  raise sqlstate 'PGRST'
    using message = jsonb_build_object(
            'code', 'PGRST',
            'message', 'The client IP header must contain one host address'
          )::text,
          detail = '{"status":400,"status_text":"Bad Request","headers":{}}';
end if;

  -- One transaction-scoped lock per IP serializes concurrent requests. Hash
  -- collisions can only serialize unrelated IPs; they cannot bypass the cap.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(pg_catalog.host(v_ip), 0)
  );

  -- Take the timestamp after waiting for the per-IP lock so the rolling
  -- window reflects the time this request actually enters the quota check.
  v_now := clock_timestamp();

  select count(*)
    into v_count
    from private_restaurant_saas.page_view_requests r
   where r.client_ip = v_ip
     and r.requested_at > v_now - interval '10 minutes';

  if v_count >= 120 then
    raise sqlstate 'PGRST'
      using message = jsonb_build_object(
              'code', 'PGRST',
              'message', 'Page view rate limit exceeded'
            )::text,
            detail = '{"status":429,"status_text":"Too Many Requests","headers":{}}';
  end if;

  insert into private_restaurant_saas.page_view_requests (client_ip, requested_at)
  values (v_ip, v_now);
end;
$function$;

revoke all on function public.enforce_page_view_rate_limit()
  from public, anon, authenticated, service_role, authenticator;
grant execute on function public.enforce_page_view_rate_limit() to anon, authenticated, service_role;

-- Preserve unrelated authenticator settings and refuse to replace a different
-- pre-request hook without an explicit migration to chain the hooks together.
do $$
declare
  v_database_oid oid := (select oid from pg_database where datname = current_database());
  v_existing text;
begin
  select regexp_replace(cfg.setting, '^pgrst\.db_pre_request=', '')
    into v_existing
    from pg_db_role_setting s
    cross join lateral unnest(s.setconfig) as cfg(setting)
   where s.setrole = 'authenticator'::regrole
     and s.setdatabase in (0, v_database_oid)
     and cfg.setting like 'pgrst.db_pre_request=%'
   order by case when s.setdatabase = v_database_oid then 0 else 1 end
   limit 1;

  if v_existing is not null
     and regexp_replace(v_existing, '\(\)$', '') <> 'public.enforce_page_view_rate_limit' then
    raise exception 'authenticator already has pgrst.db_pre_request=%; chain it explicitly before enabling the page-view hook', v_existing;
  end if;

  execute format(
    'alter role authenticator in database %I set pgrst.db_pre_request to %L',
    current_database(),
    'public.enforce_page_view_rate_limit'
  );
end
$$;

notify pgrst, 'reload config';

-- Keep only a bounded recent history. Each run deletes at most 5,000 expired
-- rows every 15 minutes (a maximum nominal throughput of 20,000 rows/hour).
-- This controls the duration of each delete, but is not a hard backlog bound:
-- if expired rows accumulate faster than that throughput, old rows can remain
-- until later runs. Monitor cron.job_run_details and table size, and increase
-- batch size/frequency or partition the table if observed ingestion exceeds it.
-- Supabase's named cron.schedule form updates a job with the same name for the
-- scheduling role, making this repeatable without accumulating duplicate jobs.
-- The indexed time predicate supports global cleanup independently of traffic.
select cron.schedule(
  'restaurant-saas-page-view-rate-limit-cleanup',
  '*/15 * * * *',
  $cron$
    delete from private_restaurant_saas.page_view_requests
     where ctid in (
       select ctid
         from private_restaurant_saas.page_view_requests
        where requested_at < clock_timestamp() - interval '24 hours'
        order by requested_at
        limit 5000
     )
  $cron$
);

