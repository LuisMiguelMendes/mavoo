// Supabase Edge Function "domains" — integração OPCIONAL com Vercel e Cloudflare.
//
// ⚠️  NÃO TESTADA contra as APIs reais (exige credenciais). Sem os secrets abaixo, a função
//     responde 501 "not_configured" e o painel cai no modo MANUAL (instruções DNS).
//     Nenhum registro/verificação é simulado.
//
// Secrets (supabase secrets set ...):
//   VERCEL_API_TOKEN, VERCEL_PROJECT_ID, [VERCEL_TEAM_ID]
//   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID   (somente para subdomínios da plataforma)
//
// Segurança: só o Super Admin pode chamar (verificado com o JWT do chamador via RPC is_super_admin).
// A função usa o JWT do próprio usuário para atualizar a tabela — NÃO usa service_role.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const VERCEL_TOKEN = Deno.env.get('VERCEL_API_TOKEN');
const VERCEL_PROJECT = Deno.env.get('VERCEL_PROJECT_ID');
const VERCEL_TEAM = Deno.env.get('VERCEL_TEAM_ID');
const CF_TOKEN = Deno.env.get('CLOUDFLARE_API_TOKEN');
const CF_ZONE = Deno.env.get('CLOUDFLARE_ZONE_ID');

const teamQs = VERCEL_TEAM ? `?teamId=${encodeURIComponent(VERCEL_TEAM)}` : '';
const vercel = async (path: string, init: RequestInit = {}) => {
  const res = await fetch(`https://api.vercel.com${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${VERCEL_TOKEN}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'unauthorized' }, 401);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: isSuper } = await supabase.rpc('is_super_admin');
  if (isSuper !== true) return json({ error: 'forbidden' }, 403);

  let payload: { action?: string; domain_id?: string };
  try { payload = await req.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  const { action, domain_id } = payload;
  if (!domain_id || !['vercel_add', 'vercel_check', 'cloudflare_dns'].includes(action ?? '')) {
    return json({ error: 'invalid_request' }, 400);
  }

  const { data: row, error: rowErr } = await supabase
    .from('restaurant_domains').select('id, domain, kind').eq('id', domain_id).maybeSingle();
  if (rowErr || !row) return json({ error: 'domain_not_found' }, 404);

  const update = async (patch: Record<string, unknown>) =>
    supabase.from('restaurant_domains').update(patch).eq('id', row.id);

  // ── Cloudflare: cria CNAME para a Vercel (apenas subdomínios da plataforma) ──
  if (action === 'cloudflare_dns') {
    if (!CF_TOKEN || !CF_ZONE) return json({ error: 'not_configured', provider: 'cloudflare' }, 501);
    if (row.kind !== 'subdomain') {
      return json({ error: 'only_subdomain', message: 'Domínios próprios do cliente ficam na zona DNS dele.' }, 400);
    }
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${CF_ZONE}/dns_records`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${CF_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'CNAME', name: row.domain, content: 'cname.vercel-dns.com', proxied: false, ttl: 1 }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.success === false) {
      const msg = body?.errors?.[0]?.message ?? `Cloudflare respondeu ${res.status}`;
      await update({ status: 'error', error_message: msg });
      return json({ error: 'cloudflare_error', message: msg }, 502);
    }
    await update({ status: 'awaiting_dns', error_message: null });
    return json({ ok: true, status: 'awaiting_dns' });
  }

  // ── Vercel ──
  if (!VERCEL_TOKEN || !VERCEL_PROJECT) return json({ error: 'not_configured', provider: 'vercel' }, 501);

  if (action === 'vercel_add') {
    const r = await vercel(`/v10/projects/${encodeURIComponent(VERCEL_PROJECT)}/domains${teamQs}`, {
      method: 'POST', body: JSON.stringify({ name: row.domain }),
    });
    // 409 = domínio já está no projeto: seguimos para a checagem
    if (!r.ok && r.status !== 409) {
      const msg = r.body?.error?.message ?? `Vercel respondeu ${r.status}`;
      await update({ status: 'error', error_message: msg });
      return json({ error: 'vercel_error', message: msg }, 502);
    }
    await update({
      status: r.body?.verified === false ? 'awaiting_dns' : 'verifying',
      verification_info: r.body?.verification ?? null,
      error_message: null,
    });
  }

  // vercel_check (também executada após vercel_add)
  const base = `/v9/projects/${encodeURIComponent(VERCEL_PROJECT)}/domains/${encodeURIComponent(row.domain)}`;
  let info = await vercel(`${base}${teamQs}`);
  if (!info.ok) {
    const msg = info.body?.error?.message ?? `Vercel respondeu ${info.status}`;
    await update({ status: 'error', error_message: msg });
    return json({ error: 'vercel_error', message: msg }, 502);
  }
  if (info.body?.verified === false) {
    const v = await vercel(`${base}/verify${teamQs}`, { method: 'POST' });
    if (v.ok) info = v;
  }
  const verified = info.body?.verified === true;
  const cfg = await vercel(`/v6/domains/${encodeURIComponent(row.domain)}/config${teamQs}`);
  const misconfigured = cfg.ok ? cfg.body?.misconfigured === true : true;

  let status = 'awaiting_dns';
  if (verified && !misconfigured) status = 'active';
  else if (verified && misconfigured) status = 'awaiting_dns';
  else status = 'verifying';

  await update({ status, verification_info: info.body?.verification ?? null, error_message: null });
  return json({ ok: true, status, verified, misconfigured });
});
