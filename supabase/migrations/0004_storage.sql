-- ════════════════════════════════════════════════════════════════
-- 0004 — Storage: bucket público de imagens, escrita restrita por restaurante
-- Caminho dos objetos: {restaurant_id}/{logo|cover|product}/{uuid}.{ext}
-- Validação no servidor: tipos MIME (sem SVG) e tamanho máximo de 5 MB.
-- ════════════════════════════════════════════════════════════════

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('restaurant-assets', 'restaurant-assets', true, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_manage_assets(object_path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare first_part text := split_part(object_path, '/', 1);
begin
  if first_part !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.has_perm(first_part::uuid, 'theme') or public.has_perm(first_part::uuid, 'menu');
end $$;

create policy assets_public_read on storage.objects for select
  using (bucket_id = 'restaurant-assets');
create policy assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'restaurant-assets' and public.can_manage_assets(name));
create policy assets_update on storage.objects for update to authenticated
  using (bucket_id = 'restaurant-assets' and public.can_manage_assets(name))
  with check (bucket_id = 'restaurant-assets' and public.can_manage_assets(name));
create policy assets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'restaurant-assets' and public.can_manage_assets(name));
