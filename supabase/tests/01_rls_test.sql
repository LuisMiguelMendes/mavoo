-- Testes de isolamento multi-tenant, permissões e RPCs.
-- Execução local: supabase test db (pgTAP-compatible TAP output).
\set ON_ERROR_STOP on
\set QUIET on
\pset format unaligned
\pset tuples_only on
\echo 1..181
set client_min_messages = warning;

-- Remove only the helper schema this test owns. This also recovers from an
-- earlier interrupted run, which may have left setup objects behind.
drop schema if exists t cascade;
-- These uniquely named probes are created in public to inspect default ACLs.
-- Clean up leftovers from executions interrupted before their rollback.
drop function if exists public._rls_execute_privilege_probe();
drop table if exists public._rls_table_privilege_probe;
begin;
create schema t;
grant usage on schema t to public;

create sequence t.tap_counter;

create function t.ok(cond boolean, msg text) returns text
language plpgsql security definer set search_path = pg_catalog, t as $$
declare n bigint;
begin
  n := pg_catalog.nextval('t.tap_counter'::regclass);
  if cond is not true then
    raise warning 'RLS TEST FAILED % - %', n, msg;
  end if;
  return pg_catalog.format('%s %s - %s', case when cond is true then 'ok' else 'not ok' end, n, msg);
end $$;

create function t.denied(stmt text, msg text) returns text language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    return t.ok(true, msg);
  end;
  return t.ok(false, msg || ' (a operação deveria ter sido negada)');
end $$;

create function t.rows(stmt text) returns bigint language plpgsql as $$
declare n bigint;
begin execute 'select count(*) from (' || stmt || ') x' into n; return n; end $$;

create function t.affected(stmt text) returns bigint language plpgsql as $$
declare n bigint;
begin execute stmt; get diagnostics n = row_count; return n; end $$;

-- Regression check: future functions must not inherit API-role EXECUTE grants.
create function public._rls_execute_privilege_probe() returns integer
language sql as $$ select 1 $$;
select t.ok(not has_function_privilege('anon', 'public._rls_execute_privilege_probe()', 'EXECUTE'),
  'funções futuras não herdam EXECUTE para anon');
select t.ok(not has_function_privilege('authenticated', 'public._rls_execute_privilege_probe()', 'EXECUTE'),
  'funções futuras não herdam EXECUTE para authenticated');
select t.ok(not has_function_privilege('service_role', 'public._rls_execute_privilege_probe()', 'EXECUTE'),
  'funções futuras não herdam EXECUTE para service_role');
drop function public._rls_execute_privilege_probe();
select t.ok(has_function_privilege('authenticated', 'public.can_manage_assets(text)', 'EXECUTE'),
  'authenticated pode chamar helper usado pelas políticas do Storage');
select t.ok(not has_function_privilege('anon', 'public.can_manage_assets(text)', 'EXECUTE'),
  'anon não pode chamar helper do Storage');
select t.ok(not has_function_privilege('service_role', 'public.can_manage_assets(text)', 'EXECUTE'),
  'service_role não recebe EXECUTE desnecessário no helper do Storage');
select t.ok(has_function_privilege('authenticated', 'public.set_order_item_preparation_status(uuid,text)', 'EXECUTE'),
  'authenticated pode registrar o preparo de itens');
select t.ok(not has_function_privilege('anon', 'public.set_order_item_preparation_status(uuid,text)', 'EXECUTE'),
  'anon não pode alterar o tempo de preparo');
select t.ok(not has_function_privilege('service_role', 'public.set_order_item_preparation_status(uuid,text)', 'EXECUTE'),
  'service_role não recebe EXECUTE desnecessário para o timer de preparo');

create table public._rls_table_privilege_probe (id integer generated always as identity primary key);
select t.ok(not has_table_privilege('anon', 'public._rls_table_privilege_probe', 'SELECT'),
  'tabelas futuras não herdam acesso para anon');
select t.ok(not has_table_privilege('authenticated', 'public._rls_table_privilege_probe', 'SELECT'),
  'tabelas futuras não herdam acesso para authenticated');
select t.ok(not has_table_privilege('service_role', 'public._rls_table_privilege_probe', 'SELECT'),
  'tabelas futuras não herdam acesso para service_role');
select t.ok(not has_sequence_privilege('anon', 'public._rls_table_privilege_probe_id_seq', 'USAGE'),
  'sequências futuras não herdam USAGE para anon');
drop table public._rls_table_privilege_probe;

select t.ok(has_table_privilege('service_role', 'public.order_items', 'SELECT'),
  'service_role pode ler itens para montar os detalhes do pedido no servidor');
select t.ok(not has_table_privilege('service_role', 'public.order_items', 'INSERT')
  and not has_table_privilege('service_role', 'public.order_items', 'UPDATE')
  and not has_table_privilege('service_role', 'public.order_items', 'DELETE')
  and not has_table_privilege('service_role', 'public.order_items', 'TRUNCATE')
  and not has_table_privilege('service_role', 'public.order_items', 'REFERENCES')
  and not has_table_privilege('service_role', 'public.order_items', 'TRIGGER'),
  'service_role não recebe escrita direta em itens de pedidos');

select t.ok(has_function_privilege('anon', 'public.enforce_page_view_rate_limit()', 'EXECUTE'),
  'anon pode executar o pre-request após impersonação pelo PostgREST');
select t.ok(has_function_privilege('authenticated', 'public.enforce_page_view_rate_limit()', 'EXECUTE'),
  'authenticated pode executar o pre-request após impersonação pelo PostgREST');
select t.ok(has_function_privilege('service_role', 'public.enforce_page_view_rate_limit()', 'EXECUTE'),
  'service_role pode executar o pre-request após impersonação pelo PostgREST');
select t.ok(not has_function_privilege('authenticator', 'public.enforce_page_view_rate_limit()', 'EXECUTE'),
  'authenticator não recebe EXECUTE porque db-pre-request roda após impersonação');
select t.ok(not exists (
  select 1
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where p.oid = 'public.enforce_page_view_rate_limit()'::regprocedure
     and a.grantee = 0
     and a.privilege_type = 'EXECUTE'
), 'PUBLIC não possui EXECUTE direto no rate limiter');
select t.ok(not has_schema_privilege('anon', 'private_restaurant_saas', 'USAGE')
  and not has_schema_privilege('authenticated', 'private_restaurant_saas', 'USAGE')
  and not has_schema_privilege('service_role', 'private_restaurant_saas', 'USAGE'),
  'papéis da API não acessam o schema privado do limitador');
select t.ok(not has_table_privilege('anon', 'private_restaurant_saas.page_view_requests', 'SELECT')
  and not has_table_privilege('authenticated', 'private_restaurant_saas.page_view_requests', 'SELECT')
  and not has_table_privilege('service_role', 'private_restaurant_saas.page_view_requests', 'SELECT'),
  'papéis da API não leem diretamente a tabela privada');
select t.ok(
  pg_get_function_arguments('public.enforce_page_view_rate_limit()'::regprocedure) = ''
  and not exists (
    select 1 from information_schema.columns
     where table_schema = 'private_restaurant_saas'
       and table_name = 'page_view_requests'
       and column_name = 'restaurant_id'
  ), 'quota é global por IP e não depende do restaurante informado pelo cliente');
select t.ok(exists (
  select 1 from cron.job
   where jobname = 'restaurant-saas-page-view-rate-limit-cleanup'
     and command like '%private_restaurant_saas.page_view_requests%'
     and username = 'postgres'
), 'pg_cron agenda a limpeza global dos registros expirados');
select t.ok((select n.nspname = 'pg_catalog'
               from pg_extension e join pg_namespace n on n.oid = e.extnamespace
              where e.extname = 'pg_cron')
  and to_regnamespace('cron') is not null,
  'pg_cron fica registrado em pg_catalog e cria o schema cron');
select t.ok(has_schema_privilege('postgres', 'cron', 'USAGE'),
  'postgres possui USAGE no schema cron para agendar jobs');
select t.ok(has_function_privilege('postgres', 'cron.schedule(text,text,text)', 'EXECUTE'),
  'postgres pode executar cron.schedule');

-- Requests outside the protected endpoint, including a GET to that path, must
-- neither require an IP nor consume quota.
select set_config('request.method', 'POST', true) \g /dev/null
select set_config('request.path', 'rpc/get_public_restaurant', true) \g /dev/null
select set_config('request.headers', '{"cf-connecting-ip":"not-an-ip"}', true) \g /dev/null
select public.enforce_page_view_rate_limit();
select t.ok(not exists (
  select 1 from private_restaurant_saas.page_view_requests
   where client_ip = '198.51.100.43'::inet
), 'RPCs diferentes de track_page_view ignoram IP e não consomem quota');
select set_config('request.path', 'rpc/track_page_view', true) \g /dev/null
select set_config('request.method', 'GET', true) \g /dev/null
select public.enforce_page_view_rate_limit();
select t.ok(not exists (
  select 1 from private_restaurant_saas.page_view_requests
   where client_ip = '198.51.100.43'::inet
), 'GET em track_page_view não consome quota');

-- Exercise the database-side quota with a supplied edge-header value,
-- independently of any tenant ID supplied to track_page_view. No restaurant ID is part of
-- the pre-request hook, so the same IP has one quota across every restaurant.
select set_config('request.method', 'POST', true) \g /dev/null
select set_config('request.path', 'rpc/track_page_view', true) \g /dev/null
select set_config('request.headers', '{"cf-connecting-ip":"198.51.100.40"}', true) \g /dev/null
do $$
begin
  for i in 1..120 loop
    perform public.enforce_page_view_rate_limit();
  end loop;
  begin
    perform public.enforce_page_view_rate_limit();
    raise exception 'FALHOU (deveria ser rate limited): 121a chamada do IP';
  exception when sqlstate 'PGRST' then
    raise notice 'ok   - 121ª chamada do mesmo IP é limitada';
  end;
end $$;
select set_config('request.headers', '{"cf-connecting-ip":"198.51.100.41"}', true) \g /dev/null
select public.enforce_page_view_rate_limit();
select t.ok(true, 'IP diferente tem quota independente');
select set_config('request.headers', '{"cf-connecting-ip":"198.51.100.40"}', true) \g /dev/null
select t.denied('select public.enforce_page_view_rate_limit()', 'trocar o restaurante não criaria outra quota para o mesmo IP');
select set_config('request.headers', '{"cf-connecting-ip":"198.51.100.43"}', true) \g /dev/null
select public.enforce_page_view_rate_limit();
select t.ok((select count(*) from private_restaurant_saas.page_view_requests where client_ip = '198.51.100.43'::inet) = 1,
  'a requisição fora do endpoint não consumiu quota; a chamada-alvo conta uma vez');
select set_config('request.headers', '{"cf-connecting-ip":"not-an-ip"}', true) \g /dev/null
select t.denied('select public.enforce_page_view_rate_limit()', 'IP inválido é rejeitado no endpoint protegido');
select set_config('request.headers', '{"x-forwarded-for":"198.51.100.42"}', true) \g /dev/null
select t.denied('select public.enforce_page_view_rate_limit()', 'rate limiter falha fechado sem o IP confiável da borda');
select set_config('request.method', '', true) \g /dev/null
select set_config('request.path', '', true) \g /dev/null
select set_config('request.headers', '{}', true) \g /dev/null

create function t.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  execute 'reset role';
  execute 'set local role authenticated';
end $$;

create function t.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  execute 'set local role anon';
end $$;

create function t.as_service_role() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  execute 'set local role service_role';
end $$;

create function t.as_root() returns void language plpgsql as $$
begin execute 'reset role'; end $$;

-- PostgREST calls db-pre-request immediately after impersonating the JWT role.
-- Exercise each role the Data API can assume; authenticator only dispatches
-- the request and does not need EXECUTE on the hook.
select set_config('request.method', 'GET', true) \g /dev/null
select set_config('request.path', '/rpc/get_public_restaurant', true) \g /dev/null
select set_config('request.headers', '{}', true) \g /dev/null
set local role anon;
select public.enforce_page_view_rate_limit();
reset role;
select t.ok(true, 'anon passa pelo hook em requisição comum');
set local role authenticated;
select public.enforce_page_view_rate_limit();
reset role;
select t.ok(true, 'authenticated passa pelo hook em requisição comum');
set local role service_role;
select public.enforce_page_view_rate_limit();
reset role;
select t.ok(true, 'service_role passa pelo hook em requisição comum');

-- ── Usuários ────────────────────────────────────────────────────
insert into auth.users (id, email) values
  (gen_random_uuid(), 'super@plataforma.test'),
  (gen_random_uuid(), 'dono-a@bar.test'),
  (gen_random_uuid(), 'func-a@bar.test'),
  (gen_random_uuid(), 'dono-b@bar.test'),
  (gen_random_uuid(), 'func-info@bar.test'),
  (gen_random_uuid(), 'func-theme@bar.test'),
  (gen_random_uuid(), 'sem-vinculo@bar.test');
select id as u_super from auth.users where email = 'super@plataforma.test' \gset
select id as u_a     from auth.users where email = 'dono-a@bar.test' \gset
select id as u_fa    from auth.users where email = 'func-a@bar.test' \gset
select id as u_b     from auth.users where email = 'dono-b@bar.test' \gset
select id as u_info  from auth.users where email = 'func-info@bar.test' \gset
select id as u_theme from auth.users where email = 'func-theme@bar.test' \gset
select id as u_none  from auth.users where email = 'sem-vinculo@bar.test' \gset
insert into public.admin_users (user_id) values (:'u_super');

-- ── Super Admin cria restaurantes ───────────────────────────────
select t.as_user(:'u_super')\g /dev/null
select (public.platform_metrics()->>'restaurants_total')::integer as baseline_restaurants,
       (public.platform_metrics()->>'mrr_cents')::integer as baseline_mrr \gset
select public.create_restaurant('Bar A', 'bar-a', 'pro', 9900) as ra \gset
select public.create_restaurant('Bar B', 'bar-b', 'basic', 4900) as rb \gset
select t.ok(:'ra' <> :'rb', 'Super Admin cria dois restaurantes');
select t.ok(t.affected(format($$update public.restaurants set favicon_url = 'https://assets.test/bar-a/icon.png' where id = %L$$, :'ra')) = 1,
  'Super Admin configura favicon apenas para o restaurante escolhido');
select t.denied($$select public.create_restaurant('Xis','www')$$, 'slug reservado é rejeitado');
select t.ok(t.rows(format('select 1 from public.restaurant_features where restaurant_id in (%L,%L)', :'ra', :'rb')) = 14,
  'create_restaurant cria 7 funcionalidades para cada restaurante criado pelo teste');
select public.add_restaurant_user(:'ra', 'dono-a@bar.test', 'admin') \g /dev/null
select public.add_restaurant_user(:'ra', 'func-a@bar.test', 'staff', '{"menu": true}') \g /dev/null
select public.add_restaurant_user(:'rb', 'dono-b@bar.test', 'admin') \g /dev/null
select t.denied($$select public.add_restaurant_user(gen_random_uuid(), 'naoexiste@x.test')$$, 'e-mail inexistente é rejeitado');
select t.ok((select count(*) from public.list_restaurant_users(:'ra')) = 2, 'Super Admin lista usuários do restaurante A');
select public.add_restaurant_user(:'ra', 'func-info@bar.test', 'staff', '{"info": true}') \g /dev/null
select public.add_restaurant_user(:'ra', 'func-theme@bar.test', 'staff', '{"theme": true}') \g /dev/null

-- dados de A e B (como Super Admin)
insert into public.categories (restaurant_id, name, position) values (:'ra', 'Bebidas', 1) returning id as ca \gset
insert into public.categories (restaurant_id, name, position) values (:'rb', 'Pratos B', 1) returning id as cb \gset
insert into public.products (restaurant_id, category_id, name, price_cents, promo_price_cents, ingredients)
  values (:'ra', :'ca', 'Chopp', 1200, 900, array['malte','lúpulo']) returning id as pa \gset
insert into public.product_options (restaurant_id, product_id, kind, name, price_cents) values (:'ra', :'pa', 'addon', 'Colarinho extra', 100);
insert into public.product_tags (restaurant_id, product_id, label) values (:'ra', :'pa', 'Happy hour');
insert into public.wifi_settings (restaurant_id, ssid, password) values (:'ra', 'BarA', 'senha-secreta-123');
insert into public.restaurant_links (restaurant_id, kind, label, url) values (:'ra', 'instagram', 'Instagram', 'https://instagram.com/bara');
insert into public.tables (restaurant_id, label) values (:'ra', 'Mesa 1') returning id as ta1 \gset
insert into public.tables (restaurant_id, label) values (:'rb', 'Mesa 1') returning id as tb1 \gset
insert into public.table_access_tokens (restaurant_id, table_id, target) values (:'ra', :'ta1', 'table') returning token as tok_a \gset
insert into public.table_access_tokens (restaurant_id, table_id, target) values (:'rb', :'tb1', 'table') returning token as tok_b \gset

-- ── Pedidos: configuração opcional, preço calculado pelo banco e isolamento ──
select t.as_anon()\g /dev/null
select t.denied(format(
  $$select public.place_restaurant_order(%L, jsonb_build_array(jsonb_build_object('product_id',%L::uuid,'quantity',1,'addon_ids','[]'::jsonb)), 'Cliente Teste', '11999999999', 'dine_in', null, %L)$$,
  :'ra', :'pa', :'tok_a'), 'pedido público é recusado quando orders está desativado');
select t.as_user(:'u_super')\g /dev/null
insert into public.restaurant_features (restaurant_id, feature_key, enabled) values (:'ra', 'orders', true)
on conflict (restaurant_id, feature_key) do update set enabled = true;
select t.as_anon()\g /dev/null
select t.denied(format(
  $$select public.place_restaurant_order(%L, jsonb_build_array(jsonb_build_object('product_id',%L::uuid,'quantity',1,'addon_ids','[]'::jsonb)), 'Cliente Teste', '11999999999', 'pickup', null, null)$$,
  :'ra', :'pa'), 'link público não envia pedido sem um QR vinculado à mesa');
select public.place_restaurant_order(
  :'ra', jsonb_build_array(jsonb_build_object('product_id', :'pa'::uuid, 'quantity', 1, 'addon_ids', '[]'::jsonb)),
  'Cliente Teste', '11999999999', 'dine_in', null, :'tok_a'
) as order_result \gset
select (:'order_result'::jsonb->>'order_id') as test_order_id \gset
select (:'order_result'::jsonb->>'access_token') as test_order_token \gset
select t.ok((:'order_result'::jsonb->>'total_cents')::integer = 900,
  'banco calcula o preço promocional sem confiar no total do cliente');
select t.as_user(:'u_super')\g /dev/null
select t.ok(t.rows(format('select 1 from public.orders where id = %L and origin = ''table'' and table_id = %L', :'test_order_id', :'ta1')) = 1,
  'pedido enviado pelo QR fica associado à mesa correta');
select id as test_order_item_id from public.order_items where order_id = :'test_order_id' limit 1 \gset
select t.as_anon()\g /dev/null
select t.denied('select 1 from public.orders', 'anon não consulta pedidos diretamente');
select t.ok(public.get_public_order_status(:'test_order_id'::uuid, :'test_order_token')#>>'{status}' = 'new',
  'token do pedido permite acompanhar somente o estado público');
select t.ok(public.get_public_order_status(:'test_order_id'::uuid, 'token-incorreto') is null,
  'token incorreto não revela o estado do pedido');
select t.as_user(:'u_a')\g /dev/null
select t.ok(t.rows(format('select 1 from public.orders where id = %L', :'test_order_id')) = 1,
  'dono A consulta seu pedido');
select t.ok(t.rows(format('select 1 from public.order_items where order_id = %L', :'test_order_id')) = 1,
  'dono A consulta os itens do pedido');
select t.denied(format($$insert into public.orders (restaurant_id,customer_name,customer_phone,fulfillment,origin,access_token_hash) values (%L,'x','11999999999','pickup','menu',repeat('0',64))$$, :'ra'),
  'cliente autenticado não cria pedido ignorando a RPC validada');
select t.denied(format($$update public.orders set status = 'completed' where id = %L$$, :'test_order_id'),
  'cliente autenticado não altera status diretamente');
select t.as_user(:'u_b')\g /dev/null
select t.ok(t.rows(format('select 1 from public.orders where id = %L', :'test_order_id')) = 0,
  'dono B não consulta pedidos de A');
select t.ok(t.rows(format('select 1 from public.order_items where order_id = %L', :'test_order_id')) = 0,
  'dono B não consulta itens do pedido de A');
select t.denied(format($$select public.set_order_item_preparation_status(%L, 'start')$$, :'test_order_item_id'),
  'dono B não inicia o preparo de um item do pedido A');
select t.denied(format($$select public.set_order_status(%L, 'confirmed')$$, :'test_order_id'),
  'dono B não altera o estado do pedido de A');
select t.as_user(:'u_a')\g /dev/null
select public.set_order_status(:'test_order_id'::uuid, 'confirmed');
select t.ok(t.rows(format('select 1 from public.orders where id = %L and status = ''confirmed''', :'test_order_id')) = 1,
  'dono A confirma seu pedido pelo fluxo de estados permitido');
select t.ok((public.set_order_item_preparation_status(:'test_order_item_id'::uuid, 'start')->>'order_status') = 'preparing'
  and (public.set_order_item_preparation_status(:'test_order_item_id'::uuid, 'start')->>'preparation_started_at') is not null,
  'timer inicia no item e move o pedido confirmado para em preparo');
select t.ok((public.set_order_item_preparation_status(:'test_order_item_id'::uuid, 'ready')->>'ready_at') is not null
  and (public.set_order_item_preparation_status(:'test_order_item_id'::uuid, 'ready')->>'preparation_seconds') ~ '^[0-9]+$',
  'timer registra quando o prato fica pronto e calcula duração real');

select t.as_user(:'u_super')\g /dev/null
insert into public.restaurant_settings (restaurant_id, menu_source, external_menu_url)
values (:'ra', 'external', 'https://menu.example.test/bar-a')
on conflict (restaurant_id) do update set menu_source = excluded.menu_source, external_menu_url = excluded.external_menu_url;
select t.as_anon()\g /dev/null
select t.ok(public.get_public_restaurant(null, 'bar-a', null)->'settings'->>'external_menu_url' = 'https://menu.example.test/bar-a',
  'página inicial pública inclui o link do cardápio externo do restaurante');
select t.ok((public.get_public_order_options(:'ra'::uuid)->>'enabled')::boolean is false,
  'pedidos ficam indisponíveis quando o restaurante usa cardápio externo');
select t.denied(format(
  $$select public.place_restaurant_order(%L, jsonb_build_array(jsonb_build_object('product_id',%L::uuid,'quantity',1,'addon_ids','[]'::jsonb)), 'Cliente Teste', '11999999999', 'dine_in', null, %L)$$,
  :'ra', :'pa', :'tok_a'), 'RPC impede pedido mesmo se chamada diretamente com cardápio externo');
select t.as_user(:'u_super')\g /dev/null
update public.restaurant_settings set menu_source = 'mavoo', external_menu_url = null where restaurant_id = :'ra';
select t.ok(to_regclass('public.restaurant_payment_connections') is null
  and to_regclass('public.mp_oauth_states') is null
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'orders'
    and column_name in ('payment_method','payment_status','payment_preference_id','payment_id'))
  and not exists (select 1 from public.restaurant_features where feature_key = 'online_payments'),
  'schema de pagamento online foi removido sem tocar no fluxo de pedidos');
select t.ok(not has_function_privilege('anon', 'public.place_restaurant_order_table_impl(uuid,jsonb,text,text,text,text,text)', 'EXECUTE'),
  'anon não executa diretamente a implementação interna dos pedidos');

select t.denied(format($$insert into public.products (restaurant_id, category_id, name, price_cents) values (%L, %L, 'Cruzado', 100)$$, :'ra', :'cb'),
  'FK composta: produto de A não pode usar categoria de B');
select t.denied(format($$insert into public.table_access_tokens (restaurant_id, table_id, target) values (%L, %L, 'table')$$, :'ra', :'tb1'),
  'FK composta: token de A não pode apontar para mesa de B');
select t.denied(format($$insert into public.products (restaurant_id, name, price_cents, promo_price_cents) values (%L, 'Promo ruim', 100, 100)$$, :'ra'),
  'preço promocional deve ser menor que o preço');
select t.denied(format($$insert into public.restaurant_links (restaurant_id, label, url) values (%L, 'XSS', 'javascript:alert(1)')$$, :'ra'),
  'URL javascript: é rejeitada pelo banco');

-- ── Dono do restaurante A ───────────────────────────────────────
select t.as_user(:'u_a')\g /dev/null
select t.ok(t.rows('select 1 from public.restaurants') = 1, 'dono A enxerga apenas 1 restaurante');
select t.ok(public.is_member(:'ra') and public.has_perm(:'ra', 'menu'), 'usuário autenticado consulta seus próprios helpers de autorização');
select t.ok(t.rows(format('select 1 from public.restaurants where id = %L', :'rb')) = 0, 'dono A não enxerga o restaurante B');
select t.ok(t.rows(format('select 1 from public.categories where restaurant_id = %L', :'rb')) = 0, 'dono A não enxerga categorias de B');
select t.ok(t.rows('select 1 from public.menu_templates') = 0, 'dono A não lista o catálogo global de layouts');
select t.ok(t.affected(format($$update public.menu_templates set enabled = false where key = 'bar'$$)) = 0,
  'dono A não altera disponibilidade global dos layouts (RLS afeta zero linhas)');
select t.denied(format($$update public.restaurant_themes set template_key = 'bar' where restaurant_id = %L$$, :'ra'), 'dono A não atribui layout');
select t.denied(format($$insert into public.restaurant_themes (restaurant_id, template_key) values (%L, 'bar')$$, :'ra'), 'dono A não cria configuração atribuindo outro layout');
select t.ok(t.affected(format($$update public.restaurant_themes set primary_color = '#abcdef' where restaurant_id = %L$$, :'ra')) = 1, 'dono A personaliza cor permitida no próprio restaurante');
select t.denied(format($$update public.restaurant_themes set visual_options = '{"show_featured":true}' where restaurant_id = %L$$, :'ra'), 'dono A não ativa destaque exclusivo de outro layout');
select t.ok(t.rows(format('select 1 from public.categories where restaurant_id = %L', :'ra')) = 1, 'dono A enxerga as próprias categorias');
select t.denied(format($$insert into public.categories (restaurant_id, name) values (%L, 'Invasão')$$, :'rb'), 'dono A não insere categoria em B (RLS)');
select t.ok(t.affected(format($$update public.restaurants set name = 'Hack' where id = %L$$, :'rb')) = 0, 'dono A não altera o restaurante B');
select t.ok(t.affected(format($$update public.categories set name = 'Hack' where restaurant_id = %L$$, :'rb')) = 0, 'dono A não altera categorias de B');
select t.ok(t.affected(format($$delete from public.products where restaurant_id = %L$$, :'rb')) = 0, 'dono A não exclui produtos de B');
select t.ok(t.affected(format($$update public.restaurants set name = 'Bar A Renovado', description = 'Desde 1990' where id = %L$$, :'ra')) = 1, 'dono A edita nome/descrição do próprio restaurante');
select t.denied(format($$update public.restaurants set slug = 'outro' where id = %L$$, :'ra'), 'dono A não altera o slug');
select t.denied(format($$update public.restaurants set status = 'inactive' where id = %L$$, :'ra'), 'dono A não altera o status');
select t.denied(format($$update public.restaurants set created_at = '2000-01-01' where id = %L$$, :'ra'), 'dono A não altera a data de criação');
select t.ok(t.affected(format($$delete from public.restaurants where id = %L$$, :'ra')) = 0, 'DELETE do restaurante afeta 0 linhas para o dono');
select t.denied(format($$insert into public.restaurant_domains (restaurant_id, domain) values (%L, 'bara.com.br')$$, :'ra'), 'dono A não cadastra domínio');
select t.ok(t.affected(format($$update public.restaurant_features set enabled = false where restaurant_id = %L$$, :'ra')) = 0, 'dono A não altera funcionalidades');
select t.ok(t.rows('select 1 from public.subscriptions') = 0, 'dono A não vê assinaturas/mensalidades');
select t.denied(format($$insert into public.subscriptions (restaurant_id, plan) values (%L, 'x') $$, :'rb'), 'dono A não cria assinatura');
select t.denied(format($$insert into public.restaurant_users (restaurant_id, user_id, role) values (%L, %L, 'admin')$$, :'rb', :'u_a'), 'dono A não se vincula ao restaurante B');
select t.denied(format($$insert into public.admin_users (user_id) values (%L)$$, :'u_a'), 'dono A não se torna Super Admin');
select t.ok(t.rows('select 1 from public.audit_logs') = 0, 'dono A não vê auditoria');
select t.denied('select * from public.platform_metrics()', 'dono A não acessa métricas da plataforma');
select t.denied(format('select * from public.list_restaurant_users(%L)', :'ra'), 'dono A não lista usuários via RPC');
select t.ok(t.affected(format($$update public.wifi_settings set password = 'nova-senha-456' where restaurant_id = %L$$, :'ra')) = 1, 'dono A altera o Wi-Fi');
select t.denied(format('select * from public.restaurant_metrics(%L)', :'rb'), 'dono A não vê métricas de B');

-- Section-level restaurant permissions must also hold for direct REST updates.
select t.as_user(:'u_info')\g /dev/null
select t.ok(t.affected(format($$update public.restaurants set name = 'Nome por info' where id = %L$$, :'ra')) = 1,
  'funcionário info pode alterar nome do restaurante');
select t.denied(format($$update public.restaurants set logo_url = 'https://example.test/logo.png' where id = %L$$, :'ra'),
  'funcionário info não pode alterar logo via API direta');
select t.denied(format($$update public.restaurants set created_at = '2000-01-01' where id = %L$$, :'ra'),
  'funcionário info não altera data de criação');
select t.as_user(:'u_theme')\g /dev/null
select t.ok(t.affected(format($$update public.restaurants set logo_url = 'https://example.test/logo.png' where id = %L$$, :'ra')) = 1,
  'funcionário theme pode alterar logo do restaurante');
select t.denied(format($$update public.restaurants set name = 'Nome sem permissão' where id = %L$$, :'ra'),
  'funcionário theme não pode alterar nome via API direta');

-- ── Funcionário A (somente permissão "menu") ────────────────────
select t.as_user(:'u_fa')\g /dev/null
select t.ok(t.affected(format($$insert into public.categories (restaurant_id, name) values (%L, 'Porções')$$, :'ra')) = 1, 'funcionário com permissão menu cria categoria');
select t.denied(format($$insert into public.restaurant_links (restaurant_id, label, url) values (%L, 'X', 'https://x.com')$$, :'ra'), 'funcionário sem permissão links não cria link');
select t.ok(t.rows('select 1 from public.wifi_settings') = 0, 'funcionário sem permissão wifi não lê a senha do Wi-Fi');
select t.ok(t.affected(format($$update public.restaurants set name = 'x' where id = %L$$, :'ra')) = 0, 'funcionário sem info/theme não altera o restaurante');
select t.denied(format($$insert into public.tables (restaurant_id, label) values (%L, 'Mesa 99')$$, :'ra'), 'funcionário sem permissão tables não cria mesa');

-- ── Usuário sem vínculo ─────────────────────────────────────────
select t.as_user(:'u_none')\g /dev/null
select t.ok(t.rows('select 1 from public.restaurants') = 0, 'usuário sem vínculo não enxerga restaurantes');
select t.ok(t.rows('select 1 from public.products') = 0, 'usuário sem vínculo não enxerga produtos');

-- service_role deliberately bypasses RLS and must remain server-only.
select t.as_service_role();
select t.ok(t.rows(format('select 1 from public.restaurants where id in (%L,%L)', :'ra', :'rb')) = 2,
  'service_role enxerga os dois tenants do teste (bypass RLS esperado)');
select t.denied('select public.is_super_admin()', 'service_role não recebe EXECUTE implícito em helper SQL');

-- ── Público (anon) ──────────────────────────────────────────────
select t.as_user(:'u_super')\g /dev/null
update public.restaurant_themes set template_key = 'bar' where restaurant_id = :'ra';
update public.restaurant_themes set template_key = 'burger' where restaurant_id = :'rb';
select t.as_user(:'u_a')\g /dev/null
select t.denied(format($$update public.restaurant_themes set template_key = 'premium' where restaurant_id = %L$$, :'ra'), 'dono A não troca o layout global após atribuição');
select t.denied(format($$update public.restaurant_themes set text_color = '#abcdef' where restaurant_id = %L$$, :'ra'), 'dono A não altera cor de texto não autorizada no layout bar');
select t.ok(t.affected(format($$update public.restaurant_themes set visual_options = '{"card_style":"compact"}' where restaurant_id = %L$$, :'ra')) = 1, 'dono A altera formato de cards permitido no layout bar');
select t.ok(t.affected(format($$update public.restaurant_themes set visual_options = '{"card_style":"compact","view_toggle":false,"show_category_numbers":false}' where restaurant_id = %L$$, :'ra')) = 1, 'dono A salva controles de alternância e numeração do cardápio');
select t.denied(format($$update public.restaurant_themes set visual_options = '{"card_style":"grid"}' where restaurant_id = %L$$, :'ra'), 'formato de card incompatível é rejeitado pelo banco');
select t.as_anon()\g /dev/null
select t.denied('select 1 from public.restaurants', 'anon não lê a tabela restaurants diretamente');
select t.denied('select public.is_super_admin()', 'anon não executa helper de autorização');
select t.denied(format('select public.has_perm(%L, %L)', :'ra', 'menu'), 'anon não consulta permissões de tenant');
select t.denied('select 1 from public.wifi_settings', 'anon não lê wifi_settings diretamente');
select t.denied('select 1 from public.feedbacks', 'anon não lê feedbacks');
select t.denied($$insert into public.feedbacks (restaurant_id, rating) values (gen_random_uuid(), 5)$$, 'anon não insere feedback direto na tabela');
select t.denied($$insert into public.page_views (restaurant_id) values (gen_random_uuid())$$, 'anon não insere page_views direto na tabela');
select t.denied($$select public.create_restaurant('Hack','hack-x')$$, 'anon não executa create_restaurant');
select public.get_public_restaurant(null, 'bar-a', null) as pub \gset
select t.ok((:'pub'::jsonb)#>>'{restaurant,name}' = 'Nome por info', 'RPC pública resolve restaurante por slug com o nome atualizado');
select t.ok((:'pub'::jsonb)#>>'{theme,template_key}' = 'bar' and (:'pub'::jsonb)#>>'{theme,visual_options,card_style}' = 'compact', 'RPC pública retorna layout e personalização do restaurante correto');
select t.ok((:'pub'::jsonb)#>>'{theme,visual_options,view_toggle}' = 'false' and (:'pub'::jsonb)#>>'{theme,visual_options,show_category_numbers}' = 'false', 'RPC pública retorna controles de alternância e numeração validados');
select t.ok((:'pub'::jsonb)#>>'{restaurant,favicon_url}' = 'https://assets.test/bar-a/icon.png', 'RPC pública retorna o favicon do restaurante resolvido');
select t.ok((:'pub'::jsonb)#>>'{wifi,ssid}' = 'BarA', 'RPC pública expõe o Wi-Fi quando a funcionalidade está ativa');
select t.ok((:'pub'::jsonb)#>>'{products,0,name}' = 'Chopp' and jsonb_array_length((:'pub'::jsonb)#>'{products,0,options}') = 1, 'RPC pública traz produtos com opções');
select t.ok((:'pub'::jsonb) -> 'table' = 'null'::jsonb, 'sem token não há mesa');
select t.ok(not ((:'pub'::jsonb)::text like '%audit%'), 'RPC pública não vaza dados internos');
select public.get_public_restaurant(null, 'bar-a', :'tok_a') as pub_t \gset
select t.ok((:'pub_t'::jsonb)#>>'{table,label}' = 'Mesa 1' and (:'pub_t'::jsonb)->>'target' = 'table', 'token válido identifica a mesa');
select public.get_public_restaurant(null, 'bar-a', :'tok_b') as pub_x \gset
select t.ok((:'pub_x'::jsonb) -> 'table' = 'null'::jsonb, 'token de outro restaurante é ignorado (anti-falsificação)');
select public.get_public_restaurant(null, 'bar-b', null) as pub_b \gset
select t.ok((:'pub_b'::jsonb)#>>'{theme,template_key}' = 'burger', 'RPC pública não mistura o layout do restaurante B com o restaurante A');
select t.as_user(:'u_super')\g /dev/null
update public.menu_templates set enabled = false where key = 'bar';
select t.as_anon()\g /dev/null
select public.get_public_restaurant(null, 'bar-a', null) as pub_fallback \gset
select t.ok((:'pub_fallback'::jsonb)#>>'{theme,template_key}' = 'classic', 'layout desativado usa fallback clássico com segurança');
select t.as_user(:'u_super')\g /dev/null
update public.menu_templates set enabled = true where key = 'bar';
select t.as_anon()\g /dev/null
select public.get_public_restaurant(null, 'bar-a', 'abc123') as pub_y \gset
select t.ok((:'pub_y'::jsonb) -> 'table' = 'null'::jsonb, 'token inventado é ignorado');
select t.ok(public.get_public_restaurant(null, 'nao-existe', null) is null, 'slug inexistente retorna nulo');
select t.ok(public.get_public_restaurant('dominio-nao-cadastrado.com', null, null) is null, 'domínio não cadastrado retorna nulo');

-- feedback
select public.submit_feedback(:'ra', 5, 'Ótimo atendimento', 'a@b.com', :'tok_a');
select t.denied(format($$select public.submit_feedback(%L, 6, 'x')$$, :'ra'), 'nota fora de 1..5 é rejeitada');
select t.denied(format($$select public.submit_feedback(%L, 3, repeat('x', 1001))$$, :'ra'), 'comentário > 1000 caracteres é rejeitado');
select public.track_page_view(:'ra', :'tok_a', '/t/xyz', 'nfc');
select public.track_page_view(:'ra', null, '/', 'hack');
select t.ok(
  position('status = ''active''' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) > 0
  and position('p_token is not null' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) > 0
  and position('t.restaurant_id = p_restaurant_id' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) > 0
  and position('t.is_active' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) > 0
  and position('p_source in (''qr'',''nfc'')' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) > 0
  and position('left(p_path, 200)' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) > 0
  and position('insert into public.page_views' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) > 0
  and position('page_view_requests' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) = 0
  and position('cf-connecting-ip' in lower(pg_get_functiondef('public.track_page_view(uuid,text,text,text)'::regprocedure))) = 0,
  'track_page_view mantém validação do tenant/token, origem, caminho limitado e gravação original sem rate limit duplicado');

-- ── Domínio: ativo resolve por host, pendente não ───────────────
select t.as_user(:'u_super')\g /dev/null
insert into public.restaurant_domains (restaurant_id, domain, status, is_primary) values (:'ra', 'www.bara.com.br', 'pending', true);
select t.as_anon()\g /dev/null
select t.ok(public.get_public_restaurant('www.bara.com.br', null, null) is null, 'domínio pendente não resolve o restaurante');
select t.as_user(:'u_super')\g /dev/null
update public.restaurant_domains set status = 'active' where domain = 'www.bara.com.br';
select t.denied(format($$insert into public.restaurant_domains (restaurant_id, domain, is_primary) values (%L, 'bara.com.br', true)$$, :'ra'), 'apenas um domínio principal por restaurante');
select t.denied(format($$insert into public.restaurant_domains (restaurant_id, domain) values (%L, 'WWW.BARA.COM.BR')$$, :'rb'), 'domínio deve ser minúsculo');
select t.denied(format($$insert into public.restaurant_domains (restaurant_id, domain) values (%L, 'www.bara.com.br')$$, :'rb'), 'domínio é único entre restaurantes');
select t.as_anon()\g /dev/null
select t.ok(public.get_public_restaurant('www.bara.com.br', null, null) #>> '{restaurant,slug}' = 'bar-a', 'domínio ativo resolve o restaurante automaticamente');

-- ── Feedback / métricas visíveis só ao dono certo ───────────────
select t.as_user(:'u_a')\g /dev/null
select t.ok(t.rows('select 1 from public.feedbacks') = 1, 'dono A vê o feedback recebido');
select t.ok(t.affected(format($$update public.feedbacks set is_read = true where restaurant_id = %L$$, :'ra')) = 1, 'dono A marca feedback como lido');
select public.restaurant_metrics(:'ra') as m \gset
select t.ok((:'m'::jsonb)->>'views_7d' = '2', 'métricas do restaurante contam os acessos');
select t.ok((:'m'::jsonb)#>>'{by_source,nfc}' = '1' and (:'m'::jsonb)#>>'{by_source,direct}' = '1', 'origem NFC e direta são distinguidas (origem inválida vira direct)');
select t.ok(jsonb_array_length((:'m'::jsonb)->'by_day') = 30, 'série diária tem 30 dias');
select t.as_user(:'u_b')\g /dev/null
select t.ok(t.rows('select 1 from public.feedbacks') = 0, 'dono B não vê feedbacks de A');
select t.ok(t.rows('select 1 from public.page_views') = 0, 'dono B não vê acessos de A');
select t.as_user(:'u_fa')\g /dev/null
select public.restaurant_metrics(:'ra') as m2 \gset
select t.ok(not ((:'m2'::jsonb) ? 'views_7d'), 'funcionário sem permissão metrics não recebe números de acesso');

-- ── Funcionalidade desativada ───────────────────────────────────
select t.as_user(:'u_super')\g /dev/null
update public.restaurant_features set enabled = false where restaurant_id = :'ra' and feature_key in ('wifi','feedback');
select t.as_anon()\g /dev/null
select public.get_public_restaurant(null, 'bar-a', null) as pub2 \gset
select t.ok((:'pub2'::jsonb) -> 'wifi' = 'null'::jsonb, 'Wi-Fi some da página quando a funcionalidade é desativada');
select t.denied(format($$select public.submit_feedback(%L, 4, 'x')$$, :'ra'), 'feedback é recusado quando a funcionalidade está desativada');

-- ── Storage ─────────────────────────────────────────────────────
select t.as_user(:'u_a')\g /dev/null
select t.ok(t.affected(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/logo/a.png')) = 1, 'dono A envia arquivo para a própria pasta');
select t.denied(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'rb' || '/logo/a.png'), 'dono A não envia arquivo para a pasta de B');
select t.denied($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', 'qualquer/coisa.png')$$, 'caminho fora do padrão é negado');
select t.as_anon()\g /dev/null
select t.denied(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/logo/b.png'), 'anon não envia arquivos');
select t.ok(t.rows('select 1 from storage.objects') = 1, 'leitura pública dos assets');
select t.as_user(:'u_fa')\g /dev/null
select t.ok(t.affected(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/product/menu.png')) = 1,
  'funcionário menu pode enviar imagem de produto');
select t.denied(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/logo/menu.png'),
  'funcionário menu não envia arquivo de identidade visual');
select t.denied(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/favicon/menu.png'),
  'funcionário menu não envia favicon');
select t.as_user(:'u_theme')\g /dev/null
select t.ok(t.affected(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/logo/theme.png')) = 1,
  'funcionário theme pode enviar logo');
select t.ok(t.affected(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/favicon/theme.png')) = 1,
  'funcionário theme pode enviar favicon');
select t.denied(format($$insert into storage.objects (bucket_id, name) values ('restaurant-assets', %L)$$, :'ra' || '/product/theme.png'),
  'funcionário theme não envia imagem de produto');

-- ── Restaurante arquivado bloqueia escrita dos usuários ─────────
select t.as_user(:'u_super')\g /dev/null
update public.restaurants set status = 'archived' where id = :'ra';
select t.as_user(:'u_a')\g /dev/null
select t.denied(format($$insert into public.categories (restaurant_id, name) values (%L, 'Depois de arquivado')$$, :'ra'), 'restaurante arquivado não aceita escrita de usuários');
select t.as_anon()\g /dev/null
select t.ok(public.get_public_restaurant(null, 'bar-a', null) is null, 'restaurante arquivado some da página pública');

-- ── Auditoria ───────────────────────────────────────────────────
select t.as_user(:'u_super')\g /dev/null
select t.ok((select count(*) from public.list_audit_logs(null, 500)) > 10, 'ações administrativas foram auditadas');
select t.ok((select count(*) from public.list_audit_logs(:'ra', 500) where table_name = 'wifi_settings') > 0, 'alterações do Wi-Fi aparecem na auditoria');
select t.ok(not exists (select 1 from public.audit_logs where changes::text like '%senha-secreta-123%' or changes::text like '%nova-senha-456%'), 'senha do Wi-Fi nunca é gravada na auditoria');
select t.ok(exists (select 1 from public.audit_logs where actor_id = :'u_a' and table_name = 'restaurants'), 'auditoria registra o ator (auth.uid)');
select t.ok((public.platform_metrics()->>'restaurants_total')::int = :'baseline_restaurants'::int + 2
  and (public.platform_metrics()->>'mrr_cents')::int = :'baseline_mrr'::int,
  'platform_metrics soma os dois restaurantes de teste e mantém trial fora do MRR');
update public.subscriptions set status = 'active' where restaurant_id = :'rb';
select t.ok((public.platform_metrics()->>'mrr_cents')::int = :'baseline_mrr'::int + 4900, 'MRR soma a assinatura ativa criada pelo teste');
select t.ok((public.platform_metrics()->>'domains_pending')::int = 0, 'contagem de domínios pendentes');

rollback;
