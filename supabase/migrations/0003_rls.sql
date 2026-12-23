-- ════════════════════════════════════════════════════════════════
-- 0003 — Row Level Security
-- Princípio: anon NÃO tem acesso direto a nenhuma tabela (a página pública
-- usa RPCs). Usuários autenticados só acessam o próprio restaurante, conforme
-- a permissão. Super Admin acessa tudo.
-- ════════════════════════════════════════════════════════════════

do $$
declare t text;
begin
  foreach t in array array[
    'restaurants','restaurant_settings','restaurant_themes','restaurant_features',
    'admin_users','restaurant_users','restaurant_domains','categories','products',
    'product_images','product_tags','product_options','restaurant_links','wifi_settings',
    'tables','table_access_tokens','feedbacks','page_views','subscriptions','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ── Restaurantes ────────────────────────────────────────────────
create policy restaurants_select on public.restaurants for select to authenticated
  using (public.is_super_admin() or public.is_member(id));
create policy restaurants_insert on public.restaurants for insert to authenticated
  with check (public.is_super_admin());
create policy restaurants_update on public.restaurants for update to authenticated
  using (public.has_perm(id, 'info') or public.has_perm(id, 'theme'))
  with check (public.has_perm(id, 'info') or public.has_perm(id, 'theme'));
create policy restaurants_delete on public.restaurants for delete to authenticated
  using (public.is_super_admin());

-- ── Configurações / tema (leitura: membros; escrita: permissão) ──
create policy settings_select on public.restaurant_settings for select to authenticated
  using (public.is_member(restaurant_id));
create policy settings_write on public.restaurant_settings for all to authenticated
  using (public.has_perm(restaurant_id, 'info')) with check (public.has_perm(restaurant_id, 'info'));

create policy themes_select on public.restaurant_themes for select to authenticated
  using (public.is_member(restaurant_id));
create policy themes_write on public.restaurant_themes for all to authenticated
  using (public.has_perm(restaurant_id, 'theme')) with check (public.has_perm(restaurant_id, 'theme'));

-- ── Funcionalidades, domínios, assinaturas: só Super Admin escreve ──
create policy features_select on public.restaurant_features for select to authenticated
  using (public.is_member(restaurant_id));
create policy features_write on public.restaurant_features for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

create policy domains_select on public.restaurant_domains for select to authenticated
  using (public.is_member(restaurant_id));
create policy domains_write on public.restaurant_domains for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

create policy subscriptions_all on public.subscriptions for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- ── Usuários ────────────────────────────────────────────────────
create policy admin_users_select on public.admin_users for select to authenticated
  using (user_id = auth.uid() or public.is_super_admin());
create policy admin_users_write on public.admin_users for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

create policy rest_users_select on public.restaurant_users for select to authenticated
  using (user_id = auth.uid() or public.is_super_admin());
create policy rest_users_write on public.restaurant_users for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

-- ── Cardápio (permissão 'menu') ─────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['categories','products','product_images','product_tags','product_options'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member(restaurant_id))', t || '_select', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.has_perm(restaurant_id, ''menu'')) with check (public.has_perm(restaurant_id, ''menu''))', t || '_write', t);
  end loop;
end $$;

-- ── Links, Wi-Fi, mesas ─────────────────────────────────────────
create policy links_all on public.restaurant_links for all to authenticated
  using (public.has_perm(restaurant_id, 'links')) with check (public.has_perm(restaurant_id, 'links'));
create policy wifi_all on public.wifi_settings for all to authenticated
  using (public.has_perm(restaurant_id, 'wifi')) with check (public.has_perm(restaurant_id, 'wifi'));
create policy tables_all on public.tables for all to authenticated
  using (public.has_perm(restaurant_id, 'tables')) with check (public.has_perm(restaurant_id, 'tables'));
create policy tokens_all on public.table_access_tokens for all to authenticated
  using (public.has_perm(restaurant_id, 'tables')) with check (public.has_perm(restaurant_id, 'tables'));

-- ── Feedbacks / métricas (inserção só via RPC) ──────────────────
create policy feedbacks_select on public.feedbacks for select to authenticated
  using (public.has_perm(restaurant_id, 'feedbacks'));
create policy feedbacks_update on public.feedbacks for update to authenticated
  using (public.has_perm(restaurant_id, 'feedbacks')) with check (public.has_perm(restaurant_id, 'feedbacks'));
create policy feedbacks_delete on public.feedbacks for delete to authenticated
  using (public.has_perm(restaurant_id, 'feedbacks'));

create policy page_views_select on public.page_views for select to authenticated
  using (public.has_perm(restaurant_id, 'metrics'));

-- ── Auditoria: somente leitura pelo Super Admin ─────────────────
create policy audit_select on public.audit_logs for select to authenticated
  using (public.is_super_admin());
