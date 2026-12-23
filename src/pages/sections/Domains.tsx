import { useState } from 'react';
import { Cloud, Copy, Globe, Plus, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { env } from '../../lib/env';
import { DOMAIN_STATUS } from '../../lib/types';
import { isValidDomain } from '../../lib/utils';
import { Badge, Button, Card, Empty, ErrorBox, Field, IconButton, Input, Loading, Modal, PageHeader, Select, useAction, useToast } from '../../components/ui';
import { useManager } from '../admin/ctx';

interface D { id: string; domain: string; kind: 'subdomain' | 'custom'; status: string; is_primary: boolean; error_message: string | null; verification_info: unknown }

// Valores documentados pela Vercel para apontar domínios. Confirme sempre no painel da Vercel do seu projeto.
const VERCEL_A = '76.76.21.21';
const VERCEL_CNAME = 'cname.vercel-dns.com';

/** Chama a Edge Function "domains". Se não houver credenciais, devolve { notConfigured: true } — nada é simulado. */
async function callDomains(action: 'vercel_add' | 'vercel_check' | 'cloudflare_dns', domainId: string) {
  const { data, error } = await supabase.functions.invoke('domains', { body: { action, domain_id: domainId } });
  if (!error) return { ok: true as const, data };
  const res = (error as { context?: Response }).context;
  let body: { error?: string; message?: string } = {};
  try { body = res ? await res.json() : {}; } catch { /* sem corpo */ }
  if (body.error === 'not_configured') return { ok: false as const, notConfigured: true as const };
  throw new Error(body.message ?? (res?.status === 404 ? 'Edge Function "domains" não publicada. Veja o README.' : error.message));
}

export default function Domains() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.from('restaurant_domains').select('id, domain, kind, status, is_primary, error_message, verification_info').eq('restaurant_id', restaurant.id).order('created_at')) as D[], [restaurant.id]);
  const feat = useData(async () => must(await supabase.from('restaurant_features').select('enabled').eq('restaurant_id', restaurant.id).eq('feature_key', 'custom_domain').maybeSingle()) as { enabled: boolean } | null, [restaurant.id]);
  const [adding, setAdding] = useState(false);
  const [help, setHelp] = useState<D | null>(null);
  const { run, busy } = useAction();
  const toast = useToast();

  const setStatus = (d: D, status: string) => run(async () => { const { error: e } = await supabase.from('restaurant_domains').update({ status, error_message: null }).eq('id', d.id); if (e) throw e; reload(); }, 'Status atualizado');
  const makePrimary = (d: D) => run(async () => {
    // o índice único parcial permite apenas um principal: desmarca o atual antes
    const off = await supabase.from('restaurant_domains').update({ is_primary: false }).eq('restaurant_id', restaurant.id).eq('is_primary', true);
    if (off.error) throw off.error;
    const on = await supabase.from('restaurant_domains').update({ is_primary: true }).eq('id', d.id);
    if (on.error) throw on.error;
    reload();
  }, 'Domínio principal definido');
  const remove = async (d: D) => {
    if (!window.confirm(`Remover ${d.domain}? Se estiver cadastrado na Vercel, remova-o lá também.`)) return;
    await run(async () => { const { error: e } = await supabase.from('restaurant_domains').delete().eq('id', d.id); if (e) throw e; reload(); }, 'Domínio removido');
  };
  const provider = async (d: D, action: 'vercel_add' | 'vercel_check' | 'cloudflare_dns') => {
    const r = await run(() => callDomains(action, d.id));
    if (!r) return;
    if (!r.ok) toast.error('Integração não configurada (sem credenciais). Use o modo manual: veja “Instruções DNS”.');
    else toast.success(action === 'vercel_check' ? 'Verificação executada' : 'Solicitação enviada');
    reload();
  };

  return (
    <>
      <PageHeader title="Domínios" desc="Configure um domínio próprio para a página pública do restaurante."
        actions={<Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Adicionar domínio</Button>} />
      {feat.data && !feat.data.enabled && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">A funcionalidade “Domínio próprio” está desativada para este restaurante (aba Funcionalidades). Como Super Admin, você ainda pode cadastrar domínios.</p>}
      <p className="mb-4 rounded-lg bg-neutral-100 p-3 text-xs text-neutral-600">
        Sem credenciais da Vercel/Cloudflare configuradas na Edge Function, o fluxo é <b>manual</b>: adicione o domínio no projeto da Vercel, configure o DNS conforme as instruções, e atualize o status aqui depois de conferir. Nada é verificado ou criado automaticamente sem credenciais.
      </p>
      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data?.length ? (
        <Empty icon={<Globe className="h-8 w-8" />} title="Nenhum domínio" desc={env.platformDomain ? `Sem domínio próprio, a página responde em https://${env.platformDomain}/r/${restaurant.slug}.` : `Sem domínio próprio, a página responde em ${window.location.origin}/r/${restaurant.slug}.`} />
      ) : (
        <div className="space-y-3">
          {data.map((d) => {
            const st = DOMAIN_STATUS[d.status] ?? DOMAIN_STATUS.pending;
            return (
              <Card key={d.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{d.domain}</p>
                  <Badge tone={st.tone}>{st.label}</Badge>
                  <Badge>{d.kind === 'subdomain' ? 'Subdomínio' : 'Domínio próprio'}</Badge>
                  {d.is_primary && <Badge tone="blue">Principal</Badge>}
                </div>
                {d.error_message && <p className="text-xs text-red-600">{d.error_message}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Select className="h-8 w-44 text-xs" value={d.status} onChange={(e) => setStatus(d, e.target.value)} aria-label="Atualizar status manualmente">
                    {Object.entries(DOMAIN_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </Select>
                  <Button size="sm" variant="secondary" onClick={() => setHelp(d)}>Instruções DNS</Button>
                  <Button size="sm" variant="secondary" loading={busy} onClick={() => provider(d, 'vercel_add')}><ShieldCheck className="h-3.5 w-3.5" />Adicionar na Vercel</Button>
                  <Button size="sm" variant="secondary" loading={busy} onClick={() => provider(d, 'vercel_check')}>Verificar</Button>
                  {d.kind === 'subdomain' && <Button size="sm" variant="secondary" loading={busy} onClick={() => provider(d, 'cloudflare_dns')}><Cloud className="h-3.5 w-3.5" />Criar DNS (Cloudflare)</Button>}
                  <span className="flex-1" />
                  {!d.is_primary && <IconButton label="Definir como principal" onClick={() => makePrimary(d)}><Star className="h-4 w-4" /></IconButton>}
                  <IconButton label="Remover" onClick={() => remove(d)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <AddModal open={adding} onClose={() => setAdding(false)} restaurantId={restaurant.id} hasAny={!!data?.length} onDone={() => { setAdding(false); reload(); }} />
      <Modal open={!!help} onClose={() => setHelp(null)} title={`Instruções DNS — ${help?.domain ?? ''}`} wide>{help && <DnsHelp d={help} />}</Modal>
    </>
  );
}

function CopyCell({ v }: { v: string }) {
  const toast = useToast();
  return <button className="inline-flex items-center gap-1 font-mono text-xs hover:underline" onClick={() => navigator.clipboard.writeText(v).then(() => toast.success('Copiado'), () => toast.error('Não foi possível copiar'))}>{v}<Copy className="h-3 w-3" /></button>;
}

function DnsHelp({ d }: { d: D }) {
  const labels = d.domain.split('.');
  const isApex = labels.length <= 2 || (labels.length === 3 && labels[1] === 'com' && labels[2] === 'br');
  return (
    <div className="space-y-4 text-sm">
      <ol className="list-decimal space-y-1 pl-5 text-neutral-700">
        <li>No projeto da Vercel: <b>Settings → Domains → Add</b> e informe <b>{d.domain}</b>.</li>
        <li>No painel DNS de quem gerencia o domínio, crie o registro abaixo.</li>
        <li>Aguarde a propagação (de minutos a algumas horas); a Vercel emite o certificado SSL sozinha.</li>
        <li>Volte aqui e atualize o status (ou use “Verificar”, se a integração estiver configurada).</li>
      </ol>
      <table className="w-full text-left text-xs">
        <thead className="text-neutral-500"><tr><th className="py-1 pr-3">Tipo</th><th className="pr-3">Nome</th><th>Valor</th></tr></thead>
        <tbody>
          {isApex
            ? <tr className="border-t border-neutral-100"><td className="py-2 pr-3">A</td><td className="pr-3">@</td><td><CopyCell v={VERCEL_A} /></td></tr>
            : <tr className="border-t border-neutral-100"><td className="py-2 pr-3">CNAME</td><td className="pr-3"><CopyCell v={labels[0]} /></td><td><CopyCell v={VERCEL_CNAME} /></td></tr>}
        </tbody>
      </table>
      <p className="text-xs text-neutral-500">Valores padrão documentados pela Vercel; confirme na tela de Domains do seu projeto, pois ela pode indicar valores específicos para o seu caso. Se usar Cloudflare, deixe o registro como “somente DNS” (nuvem cinza).</p>
      {d.verification_info ? <pre className="max-h-40 overflow-auto rounded-lg bg-neutral-50 p-3 text-xs">{JSON.stringify(d.verification_info, null, 2)}</pre> : null}
    </div>
  );
}

function AddModal({ open, onClose, onDone, restaurantId, hasAny }: { open: boolean; onClose(): void; onDone(): void; restaurantId: string; hasAny: boolean }) {
  const [domain, setDomain] = useState('');
  const { run, busy } = useAction();
  const value = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const valid = isValidDomain(value);
  const save = async () => {
    const ok = await run(async () => {
      const { error } = await supabase.from('restaurant_domains').insert({ restaurant_id: restaurantId, domain: value, kind: 'custom', is_primary: !hasAny });
      if (error) throw new Error(error.code === '23505' ? 'Este domínio já está cadastrado.' : error.message);
      return true;
    }, 'Domínio cadastrado');
    if (ok) { setDomain(''); onDone(); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Adicionar domínio"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={!valid} onClick={save}>Cadastrar</Button></>}>
      <Field label="Domínio próprio" error={domain && !valid ? 'Domínio inválido.' : null}><Input value={domain} placeholder="www.barcentral.com.br" onChange={(e) => setDomain(e.target.value)} autoFocus /></Field>
      <p className="text-xs text-neutral-500">O domínio nasce como “Pendente”. A página só passa a responder por ele quando o status for “Ativo”.</p>
    </Modal>
  );
}
