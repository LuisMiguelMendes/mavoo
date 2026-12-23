-- Enforce the same section-level permissions for direct Data API updates to
-- restaurants that the UI presents for Info and Identity.
-- `restaurants_update` remains broad enough for either permission; this
-- trigger rejects changes to fields outside the caller's permission.
create or replace function public.protect_restaurant_columns()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if public.is_super_admin() then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.slug is distinct from old.slug
     or new.status is distinct from old.status
     or new.created_at is distinct from old.created_at
     or new.updated_at is distinct from old.updated_at then
    raise exception 'Apenas o Super Admin pode alterar identificador, slug, status ou timestamps'
      using errcode = '42501';
  end if;

  if (new.name is distinct from old.name
      or new.description is distinct from old.description)
     and not public.has_perm(old.id, 'info') then
    raise exception 'Sem permissão para alterar informações do restaurante'
      using errcode = '42501';
  end if;

  if (new.logo_url is distinct from old.logo_url
      or new.cover_url is distinct from old.cover_url)
     and not public.has_perm(old.id, 'theme') then
    raise exception 'Sem permissão para alterar a identidade visual do restaurante'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;
