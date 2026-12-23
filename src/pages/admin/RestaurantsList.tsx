import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, ExternalLink, Plus, Power, Search, Settings2, Store, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { env } from '../../lib/env';
import { buildUrls } from '../../lib/tenant';
import { formatMoney, isValidSlug, slugify } from '../../lib/utils';
import { Badge, Button, Card, Empty, ErrorBox, Field, IconButton, Input, Loading, Modal, PageHeader, Select, useAction } from '../../components/ui';

interface Row {
  id: string; slug: string; name: string; status: 'active' | 'inactive' | 'archived'; created_at: string;
  subscriptions: { plan: string; price_cents: number; status: string }[] | { plan: string; price_cents: number; status: string } | null;
  restaurant_domains: { domain: string; status: string; is_primary: boolean }[];
}
const STATUS = { active: { l: 'Ativo', t: 'green' }, inactive: { l: 'Desativado', t: 'amber' }, archived: { l: 'Arquivado', t: 'gray' } } as const;
const SUB: Record<string, string> = { trial: 'Teste', active: 'Ativa', past_due: 'Em atraso', canceled: 'Cancelada' };

export default function RestaurantsList() {
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.from('restaurants')
      .select('id, slug, name, status, created_at, subscriptions(plan, price_cents, status), restaurant_domains(domain, status, is_primary)')
      .order('created_at', { ascending: false })) as unknown as Row[], []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | Row['status']>('all');
  const [creating, setCreating] = useState(false);
  const { run } = useAction();

  const rows = useMemo(() => (data ?? []).filter((r) =>
    (filter === 'all' ? r.status !== 'archived' : r.status === filter) &&
    (r.name + ' ' + r.slug).toLowerCase().includes(q.toLowerCase())), [data, q, filter]);

  const setStatus = async (r: Row, status: Row['status']) => {
    const msg = status === 'archived' ? `Arquivar "${r.name}"? A página pública sai do ar e os usuários perdem o acesso.` : null;
    if (msg && !window.confirm(msg)) return;
    await run(async () => { const { error: e } = await supabase.from('restaurants').update({ status }).eq('id', r.id); if (e) throw e; reload(); },
      status === 'active' ? 'Restaurante ativado' : status === 'inactive' ? 'Restaurante desativado' : 'Restaurante arquivado');
  };

  const deleteRestaurant = async (r: Row) => {
    const confirmation = window.prompt(
      `A exclusão é permanente e apaga cardápio, usuários vinculados, arquivos e configurações de “${r.name}”.\n\nDigite o slug “${r.slug}” para confirmar:`,
    );
    if (confirmation !== r.slug) return;
    await run(async () => {
      const { error: e } = await supabase.from('restaurants').delete().eq('id', r.id);
      if (e) throw e;
      reload();
    }, 'Restaurante e dados vinculados excluídos permanentemente');
  };

  return (
    <>
      <PageHeader title="Restaurantes" desc="Cadastre e administre todos os estabelecimentos da plataforma."
        actions={<Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Novo restaurante</Button>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-neutral-400" />
          <Input className="pl-9" placeholder="Buscar por nome ou slug" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
        </div>
        <Select className="w-44" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filtrar por status">
          <option value="all">Todos (exceto arquivados)</option>
          <option value="active">Ativos</option>
          <option value="inactive">Desativados</option>
          <option value="archived">Arquivados</option>
        </Select>
      </div>

      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : rows.length === 0 ? (
        <Empty icon={<Store className="h-8 w-8" />} title="Nenhum restaurante encontrado" desc="Cadastre o primeiro estabelecimento para começar."
          action={<Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Novo restaurante</Button>} />
      ) : (
        <Card className="divide-y divide-neutral-100">
          {rows.map((r) => {
            const sub = Array.isArray(r.subscriptions) ? r.subscriptions[0] : r.subscriptions;
            const urls = buildUrls({ slug: r.slug, domains: r.restaurant_domains, platformDomain: env.platformDomain, origin: window.location.origin });
            return (
              <div key={r.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/admin/restaurantes/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                    <Badge tone={STATUS[r.status].t}>{STATUS[r.status].l}</Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-neutral-500">/{r.slug} · {sub ? `${sub.plan} · ${formatMoney(sub.price_cents)}/mês · ${SUB[sub.status] ?? sub.status}` : 'sem plano'}</p>
                </div>
                <div className="flex items-center gap-1">
                  <a href={urls.home} target="_blank" rel="noreferrer" className="press inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-neutral-600 hover:bg-neutral-100"><ExternalLink className="h-3.5 w-3.5" />Página</a>
                  <Link to={`/admin/restaurantes/${r.id}`} className="press inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-neutral-600 hover:bg-neutral-100"><Settings2 className="h-3.5 w-3.5" />Administrar</Link>
                  {r.status === 'active' && <IconButton label="Desativar" onClick={() => setStatus(r, 'inactive')}><Power className="h-4 w-4" /></IconButton>}
                  {r.status !== 'active' && <IconButton label="Ativar" onClick={() => setStatus(r, 'active')}><Power className="h-4 w-4 text-emerald-600" /></IconButton>}
                  {r.status !== 'archived' && <IconButton label="Arquivar" onClick={() => setStatus(r, 'archived')}><Archive className="h-4 w-4" /></IconButton>}
                  <IconButton label={`Excluir permanentemente ${r.name}`} onClick={() => deleteRestaurant(r)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
                </div>
              </div>
            );
          })}
        </Card>
      )}
      <CreateModal open={creating} onClose={() => setCreating(false)} onDone={() => { setCreating(false); reload(); }} />
    </>
  );
}

function CreateModal({ open, onClose, onDone }: { open: boolean; onClose(): void; onDone(): void }) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [touched, setTouched] = useState(false);
  const [plan, setPlan] = useState('basic');
  const [price, setPrice] = useState('');
  const { run, busy } = useAction();
  const slugErr = slug && !isValidSlug(slug) ? 'Use 3–42 caracteres: letras minúsculas, números e hífen.' : null;

  const submit = async () => {
    const cents = price.trim() ? Math.round(Number(price.replace(',', '.')) * 100) : 0;
    if (!Number.isFinite(cents) || cents < 0) return void run(async () => { throw new Error('Mensalidade inválida'); });
    const ok = await run(async () => {
      const { error } = await supabase.rpc('create_restaurant', { p_name: name, p_slug: slug, p_plan: plan, p_price_cents: cents });
      if (error) throw new Error(error.code === '23505' ? 'Este slug já está em uso.' : error.code === '23514' ? 'Slug inválido ou reservado.' : error.message);
      return true;
    }, 'Restaurante criado');
    if (ok) { setName(''); setSlug(''); setTouched(false); setPrice(''); onDone(); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Novo restaurante"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={name.trim().length < 2 || !isValidSlug(slug)} onClick={submit}>Criar</Button></>}>
      <Field label="Nome"><Input value={name} maxLength={120} onChange={(e) => { setName(e.target.value); if (!touched) setSlug(slugify(e.target.value)); }} autoFocus /></Field>
      <Field label="Slug (endereço)" error={slugErr} hint={`Endereço: ${env.platformDomain ? `https://${env.platformDomain}/r/${slug || 'slug'}` : `${window.location.origin}/r/${slug || 'slug'}`}`}>
        <Input value={slug} onChange={(e) => { setTouched(true); setSlug(e.target.value.toLowerCase()); }} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Plano"><Input value={plan} maxLength={40} onChange={(e) => setPlan(e.target.value)} /></Field>
        <Field label="Mensalidade (R$)"><Input inputMode="decimal" placeholder="0,00" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
      </div>
      <p className="text-xs text-neutral-500">O restaurante nasce com tema, funcionalidades padrão e assinatura em teste. Depois, vincule um usuário na aba “Usuários”.</p>
    </Modal>
  );
}
