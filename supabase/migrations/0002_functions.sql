-- ════════════════════════════════════════════════════════════════
-- 0002 — Funções auxiliares de permissão e RPCs
-- Leitura pública NUNCA acessa tabelas diretamente: passa por RPCs
-- SECURITY DEFINER que expõem apenas dados públicos do tenant ativo.
-- ════════════════════════════════════════════════════════════════

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid())
$$;

create or replace function public.is_member(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or exists (
    select 1 from public.restaurant_users ru
    join public.restaurants r on r.id = ru.restaurant_id
    where ru.restaurant_id = rid and ru.user_id = auth.uid()
      and ru.active and r.status <> 'archived')
$$;

-- admin do restaurante: tudo; funcionário: apenas permissões marcadas
create or replace function public.has_perm(rid uuid, perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or exists (
    select 1 from public.restaurant_users ru
    join public.restaurants r on r.id = ru.restaurant_id
    where ru.restaurant_id = rid and ru.user_id = auth.uid()
      and ru.active and r.status <> 'archived'
      and (ru.role = 'admin' or coalesce((ru.permissions ->> perm) = 'true', false)))
$$;

-- ── Impede que usuários do restaurante alterem slug/status ──────
create or replace function public.protect_restaurant_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then
    if new.slug is distinct from old.slug or new.status is distinct from old.status or new.id is distinct from old.id then
      raise exception 'Apenas o Super Admin pode alterar slug ou status' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger trg_restaurants_protect before update on public.restaurants
  for each row execute function public.protect_restaurant_columns();

-- ── Página pública: resolve tenant por domínio ou slug ──────────
create or replace function public.get_public_restaurant(
  p_host text default null, p_slug text default null, p_token text default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r public.restaurants; tok public.table_access_tokens; tb public.tables;
  feats jsonb; menu_on boolean; result jsonb;
begin
  if p_host is not null and length(p_host) > 0 then
    select rs.* into r from public.restaurants rs
      join public.restaurant_domains d on d.restaurant_id = rs.id
     where d.domain = lower(p_host) and d.status = 'active' and rs.status = 'active' limit 1;
  end if;
  if r.id is null and p_slug is not null then
    select * into r from public.restaurants where slug = lower(p_slug) and status = 'active';
  end if;
  if r.id is null then return null; end if;

  select coalesce(jsonb_object_agg(feature_key, enabled), '{}'::jsonb) into feats
    from public.restaurant_features where restaurant_id = r.id;
  menu_on := coalesce((feats ->> 'menu')::boolean, false);

  if p_token is not null then
    select * into tok from public.table_access_tokens
     where token = p_token and restaurant_id = r.id and is_active;
    if tok.id is not null and tok.table_id is not null then
      select * into tb from public.tables where id = tok.table_id and is_active;
      if tb.id is null then tok := null; end if;
    end if;
  end if;

  result := jsonb_build_object(
    'restaurant', jsonb_build_object('id', r.id, 'slug', r.slug, 'name', r.name,
                    'description', r.description, 'logo_url', r.logo_url, 'cover_url', r.cover_url),
    'settings', (select to_jsonb(s) - 'restaurant_id' - 'updated_at'
                   from public.restaurant_settings s where s.restaurant_id = r.id),
    'theme', (select to_jsonb(t) - 'restaurant_id' - 'updated_at'
                from public.restaurant_themes t where t.restaurant_id = r.id),
    'features', feats,
    'links', case when coalesce((feats ->> 'links')::boolean, false) then
      coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'label', l.label, 'url', l.url) order by l.position)
                  from public.restaurant_links l where l.restaurant_id = r.id and l.is_active), '[]'::jsonb)
      else '[]'::jsonb end,
    'wifi', case when coalesce((feats ->> 'wifi')::boolean, false) then
      (select jsonb_build_object('ssid', w.ssid, 'password', w.password, 'security', w.security, 'hidden', w.hidden)
         from public.wifi_settings w where w.restaurant_id = r.id and w.enabled)
      else null end,
    'categories', case when menu_on then
      coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description) order by c.position)
                  from public.categories c where c.restaurant_id = r.id and c.is_active), '[]'::jsonb)
      else '[]'::jsonb end,
    'products', case when menu_on then
      coalesce((select jsonb_agg(jsonb_build_object(
          'id', p.id, 'category_id', p.category_id, 'name', p.name, 'description', p.description,
          'price_cents', p.price_cents, 'promo_price_cents', p.promo_price_cents,
          'ingredients', to_jsonb(p.ingredients), 'is_available', p.is_available, 'is_featured', p.is_featured,
          'images', (select coalesce(jsonb_agg(i.url order by i.position), '[]'::jsonb) from public.product_images i where i.product_id = p.id),
          'tags', (select coalesce(jsonb_agg(t.label order by t.label), '[]'::jsonb) from public.product_tags t where t.product_id = p.id),
          'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'name', o.name, 'price_cents', o.price_cents) order by o.position), '[]'::jsonb)
                        from public.product_options o where o.product_id = p.id and o.is_available)
        ) order by p.position)
        from public.products p
       where p.restaurant_id = r.id
         and (p.category_id is null or exists (select 1 from public.categories c2 where c2.id = p.category_id and c2.is_active))
      ), '[]'::jsonb)
      else '[]'::jsonb end,
    'table', case when tb.id is not null then jsonb_build_object('id', tb.id, 'label', tb.label) else null end,
    'target', tok.target
  );
  return result;
end $$;

-- ── Registro de acesso (anônimo) ────────────────────────────────
create or replace function public.track_page_view(
  p_restaurant_id uuid, p_token text default null, p_path text default null, p_source text default 'direct'
) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid; src text := case when p_source in ('qr','nfc') then p_source else 'direct' end;
begin
  if not exists (select 1 from public.restaurants where id = p_restaurant_id and status = 'active') then return; end if;
  if p_token is not null then
    select t.table_id into tid from public.table_access_tokens t
     where t.token = p_token and t.restaurant_id = p_restaurant_id and t.is_active;
  end if;
  insert into public.page_views (restaurant_id, table_id, path, source)
  values (p_restaurant_id, tid, left(p_path, 200), src);
end $$;

-- ── Feedback privado (anônimo) ──────────────────────────────────
create or replace function public.submit_feedback(
  p_restaurant_id uuid, p_rating integer, p_comment text default null,
  p_contact text default null, p_token text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid;
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Nota inválida'; end if;
  if p_comment is not null and char_length(p_comment) > 1000 then raise exception 'Comentário muito longo'; end if;
  if p_contact is not null and char_length(p_contact) > 160 then raise exception 'Contato muito longo'; end if;
  if not exists (select 1 from public.restaurants where id = p_restaurant_id and status = 'active') then
    raise exception 'Restaurante indisponível';
  end if;
  if not coalesce((select enabled from public.restaurant_features
                    where restaurant_id = p_restaurant_id and feature_key = 'feedback'), false) then
    raise exception 'Feedback desativado para este restaurante';
  end if;
  -- limite global anti-flood por restaurante
  if (select count(*) from public.feedbacks
       where restaurant_id = p_restaurant_id and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Muitos envios recentes. Tente novamente em alguns minutos.';
  end if;
  if p_token is not null then
    select t.table_id into tid from public.table_access_tokens t
     where t.token = p_token and t.restaurant_id = p_restaurant_id and t.is_active;
  end if;
  insert into public.feedbacks (restaurant_id, table_id, rating, comment, contact)
  values (p_restaurant_id, tid, p_rating, nullif(trim(p_comment), ''), nullif(trim(p_contact), ''));
end $$;

-- ── Super Admin: criar restaurante com configuração padrão ──────
create or replace function public.create_restaurant(
  p_name text, p_slug text, p_plan text default 'basic', p_price_cents integer default 0
) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if not public.is_super_admin() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  insert into public.restaurants (name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into rid;
  insert into public.restaurant_settings (restaurant_id) values (rid);
  insert into public.restaurant_themes (restaurant_id) values (rid);
  insert into public.restaurant_features (restaurant_id, feature_key, enabled)
    select rid, k, k <> 'custom_domain'
    from unnest(array['menu','comanda','wifi','links','feedback','tables','custom_domain']) as k;
  insert into public.subscriptions (restaurant_id, plan, price_cents, status)
    values (rid, coalesce(nullif(trim(p_plan), ''), 'basic'), greatest(coalesce(p_price_cents, 0), 0), 'trial');
  return rid;
end $$;

-- ── Super Admin: usuários do restaurante ────────────────────────
create or replace function public.add_restaurant_user(
  p_restaurant_id uuid, p_email text, p_role text default 'staff', p_permissions jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; rid uuid;
begin
  if not public.is_super_admin() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if p_role not in ('admin','staff') then raise exception 'Perfil inválido'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if uid is null then
    raise exception 'Usuário não encontrado. Peça para a pessoa criar a conta na tela de login primeiro.';
  end if;
  insert into public.restaurant_users (restaurant_id, user_id, role, permissions)
  values (p_restaurant_id, uid, p_role, coalesce(p_permissions, '{}'::jsonb))
  on conflict (restaurant_id, user_id)
  do update set role = excluded.role, permissions = excluded.permissions, active = true
  returning id into rid;
  return rid;
end $$;

create or replace function public.list_restaurant_users(p_restaurant_id uuid)
returns table (id uuid, user_id uuid, email text, role text, permissions jsonb, active boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_super_admin() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return query
    select ru.id, ru.user_id, u.email::text, ru.role, ru.permissions, ru.active
      from public.restaurant_users ru join auth.users u on u.id = ru.user_id
     where ru.restaurant_id = p_restaurant_id order by u.email;
end $$;

create or replace function public.list_audit_logs(p_restaurant_id uuid default null, p_limit integer default 100)
returns table (id bigint, restaurant_id uuid, actor_email text, action text, table_name text,
               record_id text, changes jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_super_admin() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return query
    select a.id, a.restaurant_id, u.email::text, a.action, a.table_name, a.record_id, a.changes, a.created_at
      from public.audit_logs a left join auth.users u on u.id = a.actor_id
     where p_restaurant_id is null or a.restaurant_id = p_restaurant_id
     order by a.created_at desc, a.id desc limit least(greatest(p_limit, 1), 500);
end $$;

-- ── Métricas ────────────────────────────────────────────────────
create or replace function public.restaurant_metrics(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.is_member(p_restaurant_id) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  res := jsonb_build_object(
    'products', (select count(*) from public.products where restaurant_id = p_restaurant_id),
    'categories', (select count(*) from public.categories where restaurant_id = p_restaurant_id),
    'tables', (select count(*) from public.tables where restaurant_id = p_restaurant_id),
    'feedbacks', (select count(*) from public.feedbacks where restaurant_id = p_restaurant_id),
    'unread_feedbacks', (select count(*) from public.feedbacks where restaurant_id = p_restaurant_id and not is_read),
    'feedback_avg', (select round(avg(rating)::numeric, 2) from public.feedbacks where restaurant_id = p_restaurant_id)
  );
  if public.has_perm(p_restaurant_id, 'metrics') then
    res := res || jsonb_build_object(
      'views_7d', (select count(*) from public.page_views where restaurant_id = p_restaurant_id and created_at > now() - interval '7 days'),
      'views_30d', (select count(*) from public.page_views where restaurant_id = p_restaurant_id and created_at > now() - interval '30 days'),
      'by_day', (
        select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'views', coalesce(c.n, 0)) order by d), '[]'::jsonb)
          from generate_series((today - 29)::timestamp, today::timestamp, interval '1 day') d
          left join (select (created_at at time zone 'America/Sao_Paulo')::date as day, count(*) n
                       from public.page_views
                      where restaurant_id = p_restaurant_id and created_at > now() - interval '32 days'
                      group by 1) c on c.day = d::date),
      'by_source', (
        select coalesce(jsonb_object_agg(source, n), '{}'::jsonb)
          from (select source, count(*) n from public.page_views
                 where restaurant_id = p_restaurant_id and created_at > now() - interval '30 days'
                 group by source) s)
    );
  end if;
  return res;
end $$;

create or replace function public.platform_metrics() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return jsonb_build_object(
    'restaurants_total', (select count(*) from public.restaurants),
    'restaurants_active', (select count(*) from public.restaurants where status = 'active'),
    'restaurants_inactive', (select count(*) from public.restaurants where status = 'inactive'),
    'restaurants_archived', (select count(*) from public.restaurants where status = 'archived'),
    'views_7d', (select count(*) from public.page_views where created_at > now() - interval '7 days'),
    'views_30d', (select count(*) from public.page_views where created_at > now() - interval '30 days'),
    'tables', (select count(*) from public.tables),
    'domains_pending', (select count(*) from public.restaurant_domains where status <> 'active'),
    'mrr_cents', (select coalesce(sum(s.price_cents), 0) from public.subscriptions s
                    join public.restaurants r on r.id = s.restaurant_id
                   where s.status = 'active' and r.status <> 'archived'),
    'subs_by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                         from (select status, count(*) n from public.subscriptions group by status) x),
    'subs_by_plan', (select coalesce(jsonb_object_agg(plan, n), '{}'::jsonb)
                       from (select plan, count(*) n from public.subscriptions group by plan) x),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'views', v) order by v desc), '[]'::jsonb)
              from (select r.id, r.name, count(pv.id) v
                      from public.restaurants r
                      left join public.page_views pv on pv.restaurant_id = r.id and pv.created_at > now() - interval '30 days'
                     group by r.id, r.name order by v desc limit 5) t)
  );
end $$;

-- ── Grants ──────────────────────────────────────────────────────
-- Públicas (anon + authenticated): apenas leitura pública e registro de acesso/feedback
revoke execute on function public.create_restaurant(text, text, text, integer) from public, anon;
revoke execute on function public.add_restaurant_user(uuid, text, text, jsonb) from public, anon;
revoke execute on function public.list_restaurant_users(uuid) from public, anon;
revoke execute on function public.list_audit_logs(uuid, integer) from public, anon;
revoke execute on function public.restaurant_metrics(uuid) from public, anon;
revoke execute on function public.platform_metrics() from public, anon;
grant execute on function public.create_restaurant(text, text, text, integer) to authenticated;
grant execute on function public.add_restaurant_user(uuid, text, text, jsonb) to authenticated;
grant execute on function public.list_restaurant_users(uuid) to authenticated;
grant execute on function public.list_audit_logs(uuid, integer) to authenticated;
grant execute on function public.restaurant_metrics(uuid) to authenticated;
grant execute on function public.platform_metrics() to authenticated;
grant execute on function public.get_public_restaurant(text, text, text) to anon, authenticated;
grant execute on function public.track_page_view(uuid, text, text, text) to anon, authenticated;
grant execute on function public.submit_feedback(uuid, integer, text, text, text) to anon, authenticated;
