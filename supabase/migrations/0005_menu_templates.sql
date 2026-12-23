-- Catálogo de layouts versionados no frontend e seleção por restaurante.
-- Pode ser reexecutada após falha parcial; não sobrescreve configurações existentes.

do $$
begin
  if to_regprocedure('public.set_updated_at()') is null then
    raise exception 'Função public.set_updated_at() não encontrada'
      using errcode = '42883', hint = 'Confirme a migration 0001 e consulte pg_proc por funções de trigger de updated_at. Não crie uma função duplicada.';
  end if;
end $$;

create table if not exists public.menu_templates (
  key text primary key check (key ~ '^[a-z][a-z0-9_-]{1,40}$'),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.menu_templates'::regclass and tgname = 'trg_menu_templates_updated' and not tgisinternal) then
    create trigger trg_menu_templates_updated before update on public.menu_templates for each row execute function public.set_updated_at();
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.menu_templates'::regclass and tgname = 'trg_audit_menu_templates' and not tgisinternal) then
    create trigger trg_audit_menu_templates after insert or update or delete on public.menu_templates for each row execute function public.audit_trigger();
  end if;
end $$;

alter table public.menu_templates enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='menu_templates' and policyname='menu_templates_super_select') then
    create policy menu_templates_super_select on public.menu_templates for select to authenticated using (public.is_super_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='menu_templates' and policyname='menu_templates_super_write') then
    create policy menu_templates_super_write on public.menu_templates for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
  end if;
end $$;

-- Colunas novas com defaults compatíveis; valores de cor, fonte e raio existentes não mudam.
alter table public.restaurant_themes add column if not exists template_key text not null default 'classic';
alter table public.restaurant_themes add column if not exists visual_options jsonb not null default '{}'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.restaurant_themes'::regclass and conname='restaurant_themes_visual_options_object_check') then
    alter table public.restaurant_themes add constraint restaurant_themes_visual_options_object_check check (jsonb_typeof(visual_options)='object');
  end if;
end $$;

insert into public.menu_templates (key,name,description) values
 ('classic','Clássico','Layout atual do Mavoobr; usado como fallback seguro.'),
 ('bar','Bar','Cardápio compacto com foco em bebidas e navegação rápida.'),
 ('pizzeria','Pizzaria','Apresentação visual com destaque para sabores e categorias.'),
 ('burger','Hamburgueria','Cards com imagens e destaque para produtos e promoções.'),
 ('premium','Premium','Apresentação editorial para restaurantes.')
on conflict (key) do nothing;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.restaurant_themes'::regclass and conname='restaurant_themes_template_key_fkey') then
    alter table public.restaurant_themes add constraint restaurant_themes_template_key_fkey foreign key (template_key) references public.menu_templates(key) on update cascade;
  end if;
end $$;

create or replace function public.protect_restaurant_theme_template() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  option_key text;
  option_key_allowed boolean;
  card_style_allowed boolean;
begin
  if tg_op = 'INSERT' then
    -- OLD não existe em INSERT: só NEW é acessado neste ramo.
    if not public.is_super_admin() then
      if new.template_key <> 'classic' then
        raise exception 'Somente o Super Admin pode atribuir o layout' using errcode = '42501';
      end if;
      if new.visual_options <> '{}'::jsonb then
        raise exception 'Opções visuais devem ser alteradas em uma configuração existente' using errcode = '42501';
      end if;
    end if;

  elsif tg_op = 'UPDATE' then
    if public.is_super_admin() then
      -- Ao atribuir outro layout, não carrega opções exclusivas do layout anterior.
      if new.template_key is distinct from old.template_key then
        new.visual_options := '{}'::jsonb;
      end if;
    else
      if new.template_key is distinct from old.template_key then
        raise exception 'Somente o Super Admin pode alterar o layout' using errcode = '42501';
      end if;

      if new.visual_options is distinct from old.visual_options then
        for option_key in
          select jsonb_object_keys(new.visual_options || old.visual_options)
        loop
          option_key_allowed :=
            (old.template_key in ('bar', 'pizzeria', 'burger') and option_key = 'card_style')
            or (old.template_key = 'premium' and option_key = 'show_featured');

          if not coalesce(option_key_allowed, false) then
            raise exception 'Opção visual não autorizada para este layout' using errcode = '42501';
          end if;
        end loop;

        if new.visual_options ? 'card_style' then
          card_style_allowed :=
            (old.template_key = 'bar' and new.visual_options->>'card_style' in ('compact', 'standard'))
            or (old.template_key = 'pizzeria' and new.visual_options->>'card_style' in ('grid', 'list'))
            or (old.template_key = 'burger' and new.visual_options->>'card_style' in ('photo', 'compact'));

          if not coalesce(card_style_allowed, false) then
            raise exception 'Formato de card inválido para este layout' using errcode = '23514';
          end if;
        end if;

        if new.visual_options ? 'show_featured'
           and (old.template_key <> 'premium'
                or jsonb_typeof(new.visual_options->'show_featured') is distinct from 'boolean') then
          raise exception 'Valor de personalização inválido' using errcode = '23514';
        end if;
      end if;

      if old.template_key in ('bar', 'burger')
         and new.text_color is distinct from old.text_color then
        raise exception 'Cor de texto não é personalizável neste layout' using errcode = '42501';
      end if;
      if old.template_key = 'bar'
         and (new.font is distinct from old.font or new.radius is distinct from old.radius) then
        raise exception 'Fonte e arredondamento não são personalizáveis neste layout' using errcode = '42501';
      end if;
    end if;
  else
    raise exception 'Operação não suportada neste trigger' using errcode = '0A000';
  end if;

  -- Exige disponibilidade ao inserir ou escolher outra chave. Permite editar
  -- opções existentes se um layout já atribuído foi posteriormente desativado.
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.menu_templates
      where key = new.template_key and enabled
    ) then
      raise exception 'Layout indisponível' using errcode = '23514';
    end if;
  elsif new.template_key is distinct from old.template_key then
    if not exists (
      select 1 from public.menu_templates
      where key = new.template_key and enabled
    ) then
      raise exception 'Layout indisponível' using errcode = '23514';
    end if;
  end if;

  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid='public.restaurant_themes'::regclass and tgname='trg_protect_restaurant_theme_template' and not tgisinternal) then
    create trigger trg_protect_restaurant_theme_template before insert or update on public.restaurant_themes for each row execute function public.protect_restaurant_theme_template();
  end if;
end $$;

-- Mantém a resolução e os filtros multi-tenant do RPC existente; o tema é limitado
-- às opções permitidas pelo template ativo no servidor.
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
    'restaurant',jsonb_build_object('id',r.id,'slug',r.slug,'name',r.name,'description',r.description,'logo_url',r.logo_url,'cover_url',r.cover_url),
    'settings',(select to_jsonb(s)-'restaurant_id'-'updated_at' from public.restaurant_settings s where s.restaurant_id=r.id),
    'theme',(select (to_jsonb(t)-'restaurant_id'-'updated_at'-'template_key'-'visual_options') || jsonb_build_object(
      'template_key',coalesce(selected_template,'classic'),
      'visual_options',case
        when selected_template='bar' and t.visual_options->>'card_style' in ('compact','standard') then jsonb_build_object('card_style',t.visual_options->'card_style')
        when selected_template='pizzeria' and t.visual_options->>'card_style' in ('grid','list') then jsonb_build_object('card_style',t.visual_options->'card_style')
        when selected_template='burger' and t.visual_options->>'card_style' in ('photo','compact') then jsonb_build_object('card_style',t.visual_options->'card_style')
        when selected_template='premium' and jsonb_typeof(t.visual_options->'show_featured')='boolean' then jsonb_build_object('show_featured',t.visual_options->'show_featured')
        else '{}'::jsonb end,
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
grant execute on function public.get_public_restaurant(text,text,text) to anon,authenticated;
