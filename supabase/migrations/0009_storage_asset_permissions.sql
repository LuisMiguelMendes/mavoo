-- Align direct Storage API writes with the asset permissions exposed by the UI.
-- Product images belong to the `menu` permission; restaurant identity assets
-- belong to `theme`. The restaurant UUID remains the first path segment.
create or replace function public.can_manage_assets(object_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  restaurant_part text := pg_catalog.split_part(object_path, '/', 1);
  asset_kind text := pg_catalog.split_part(object_path, '/', 2);
begin
  if restaurant_part !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  if asset_kind = 'product' then
    return public.has_perm(restaurant_part::uuid, 'menu');
  elsif asset_kind in ('logo', 'cover') then
    return public.has_perm(restaurant_part::uuid, 'theme');
  end if;

  return false;
end;
$function$;
