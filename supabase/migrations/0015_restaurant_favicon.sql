-- Tenant-specific favicon stored in the existing public asset bucket.
alter table public.restaurants add column if not exists favicon_url text;

do $migration$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.restaurants'::regclass
      and conname = 'restaurants_favicon_url_check'
  ) then
    alter table public.restaurants add constraint restaurants_favicon_url_check
      check (favicon_url is null or favicon_url ~* '^https?://');
  end if;
end
$migration$;

-- Only restaurant owners and staff with theme permission may update this field.
create or replace function public.protect_restaurant_columns()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $function$
begin
  if public.is_super_admin() then return new; end if;
  if new.id is distinct from old.id
     or new.slug is distinct from old.slug
     or new.status is distinct from old.status
     or new.created_at is distinct from old.created_at
     or new.updated_at is distinct from old.updated_at then
    raise exception 'Apenas o Super Admin pode alterar identificador, slug, status ou timestamps' using errcode = '42501';
  end if;
  if (new.name is distinct from old.name or new.description is distinct from old.description)
     and not public.has_perm(old.id, 'info') then
    raise exception 'Sem permissão para alterar informações do restaurante' using errcode = '42501';
  end if;
  if (new.logo_url is distinct from old.logo_url
      or new.cover_url is distinct from old.cover_url
      or new.favicon_url is distinct from old.favicon_url)
     and not public.has_perm(old.id, 'theme') then
    raise exception 'Sem permissão para alterar a identidade visual do restaurante' using errcode = '42501';
  end if;
  return new;
end;
$function$;

-- Reuse the established Storage policy callback; favicon assets require theme permission.
create or replace function public.can_manage_assets(object_path text)
returns boolean language plpgsql stable security definer set search_path = pg_catalog, public as $function$
declare
  restaurant_part text := pg_catalog.split_part(object_path, '/', 1);
  asset_kind text := pg_catalog.split_part(object_path, '/', 2);
begin
  if restaurant_part !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  if asset_kind = 'product' then
    return public.has_perm(restaurant_part::uuid, 'menu');
  elsif asset_kind in ('logo', 'cover', 'favicon') then
    return public.has_perm(restaurant_part::uuid, 'theme');
  end if;
  return false;
end;
$function$;

-- Preserve the existing public RPC behavior and expose only the restaurant's own favicon URL.
create or replace function public.get_public_restaurant(p_host text default null,p_slug text default null,p_token text default null) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare r public.restaurants; tok public.table_access_tokens; tb public.tables; feats jsonb; menu_on boolean; result jsonb; selected_template text;
begin
  if p_host is not null and length(p_host)>0 then
    select rs.* into r from public.restaurants rs join public.restaurant_domains d on d.restaurant_id=rs.id where d.domain=lower(p_host) and d.status='active' and rs.status='active' limit 1;
  end if;
  if r.id is null and p_slug is not null then select * into r from public.restaurants where slug=lower(p_slug) and status='active'; end if;
  if r.id is null then return null; end if;
  select coalesce(jsonb_object_agg(feature_key,enabled),'{}'::jsonb) into feats from public.restaurant_features where restaurant_id=r.id;
  menu_on := coalesce((feats->>'menu')::boolean,false);
  select t.template_key into selected_template from public.restaurant_themes t join public.menu_templates mt on mt.key=t.template_key and mt.enabled where t.restaurant_id=r.id;
  if p_token is not null then
    select * into tok from public.table_access_tokens where token=p_token and restaurant_id=r.id and is_active;
    if tok.id is not null and tok.table_id is not null then select * into tb from public.tables where id=tok.table_id and is_active; if tb.id is null then tok:=null; end if; end if;
  end if;
  result := jsonb_build_object(
    'restaurant',jsonb_build_object('id',r.id,'slug',r.slug,'name',r.name,'description',r.description,'logo_url',r.logo_url,'cover_url',r.cover_url,'favicon_url',r.favicon_url),
    'settings',(select to_jsonb(s)-'restaurant_id'-'updated_at' from public.restaurant_settings s where s.restaurant_id=r.id),
    'theme',(select (to_jsonb(t)-'restaurant_id'-'updated_at'-'template_key'-'visual_options') || jsonb_build_object(
      'template_key',coalesce(selected_template,'classic'),
      'visual_options',jsonb_strip_nulls(jsonb_build_object(
        'card_style',case
          when selected_template in ('classic','pizzeria','premium') and t.visual_options->>'card_style' in ('grid','list') then t.visual_options->'card_style'
          when selected_template='bar' and t.visual_options->>'card_style' in ('compact','standard') then t.visual_options->'card_style'
          when selected_template='burger' and t.visual_options->>'card_style' in ('photo','compact') then t.visual_options->'card_style'
          else null end,
        'view_toggle',case when jsonb_typeof(t.visual_options->'view_toggle')='boolean' then t.visual_options->'view_toggle' else null end,
        'show_category_numbers',case when jsonb_typeof(t.visual_options->'show_category_numbers')='boolean' then t.visual_options->'show_category_numbers' else null end,
        'show_featured',case when selected_template='premium' and jsonb_typeof(t.visual_options->'show_featured')='boolean' then t.visual_options->'show_featured' else null end
      )),
      'text_color',case when selected_template in ('bar','burger') then '#111827' else t.text_color end,
      'font',case when selected_template='bar' then 'system' else t.font end,
      'radius',case when selected_template='bar' then 'lg' else t.radius end
    ) from public.restaurant_themes t where t.restaurant_id=r.id),
    'features',feats,
    'links',case when coalesce((feats->>'links')::boolean,false) then coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'kind',l.kind,'label',l.label,'url',l.url) order by l.position) from public.restaurant_links l where l.restaurant_id=r.id and l.is_active),'[]'::jsonb) else '[]'::jsonb end,
    'wifi',case when coalesce((feats->>'wifi')::boolean,false) then (select jsonb_build_object('ssid',w.ssid,'password',w.password,'security',w.security,'hidden',w.hidden) from public.wifi_settings w where w.restaurant_id=r.id and w.enabled) else null end,
    'categories',case when menu_on then coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'description',c.description) order by c.position) from public.categories c where c.restaurant_id=r.id and c.is_active),'[]'::jsonb) else '[]'::jsonb end,
    'products',case when menu_on then coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'category_id',p.category_id,'name',p.name,'description',p.description,'price_cents',p.price_cents,'promo_price_cents',p.promo_price_cents,
      'ingredients',to_jsonb(p.ingredients),'is_available',p.is_available,'is_featured',p.is_featured,
      'images',(select coalesce(jsonb_agg(i.url order by i.position),'[]'::jsonb) from public.product_images i where i.product_id=p.id),
      'tags',(select coalesce(jsonb_agg(tg.label order by tg.label),'[]'::jsonb) from public.product_tags tg where tg.product_id=p.id),
      'options',(select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'kind',o.kind,'name',o.name,'price_cents',o.price_cents) order by o.position),'[]'::jsonb) from public.product_options o where o.product_id=p.id and o.is_available)
    ) order by p.position) from public.products p where p.restaurant_id=r.id and (p.category_id is null or exists (select 1 from public.categories c2 where c2.id=p.category_id and c2.is_active))),'[]'::jsonb) else '[]'::jsonb end,
    'table',case when tok.table_id is not null then jsonb_build_object('id',tb.id,'label',tb.label) else null end,
    'target',tok.target
  );
  return result;
end $$;
grant execute on function public.get_public_restaurant(text,text,text) to anon, authenticated;
