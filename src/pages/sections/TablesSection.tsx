import { useState } from 'react';
import { Copy, Download, Nfc, Plus, QrCode, RefreshCw, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { env } from '../../lib/env';
import { buildUrls } from '../../lib/tenant';
import { Badge, Button, Card, Empty, ErrorBox, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Toggle, useAction, useToast } from '../../components/ui';
import { QrImage, downloadQrPng } from '../../components/QrImage';
import { useManager } from '../admin/ctx';

interface Tok { id: string; table_id: string | null; token: string; target: 'home' | 'menu' | 'table'; label: string | null; is_active: boolean; created_at: string }
interface Tab { id: string; label: string; nfc_uid: string | null; is_active: boolean }
const TARGET: Record<string, string> = { home: 'Página do restaurante', menu: 'Cardápio', table: 'Mesa' };

export default function TablesSection() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () => {
    const [t, k, d] = await Promise.all([
      supabase.from('tables').select('id, label, nfc_uid, is_active').eq('restaurant_id', restaurant.id).order('label'),
      supabase.from('table_access_tokens').select('id, table_id, token, target, label, is_active, created_at').eq('restaurant_id', restaurant.id).order('created_at'),
      supabase.from('restaurant_domains').select('domain, status, is_primary').eq('restaurant_id', restaurant.id),
    ]);
    return { tables: must(t) as Tab[], tokens: must(k) as Tok[], domains: must(d) as { domain: string; status: string; is_primary: boolean }[] };
  }, [restaurant.id]);
  const [newTable, setNewTable] = useState(false);
  const [newGeneral, setNewGeneral] = useState(false);
  const [qr, setQr] = useState<{ url: string; title: string; caption: string } | null>(null);
  const { run } = useAction();
  const toast = useToast();

  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  const urls = buildUrls({ slug: restaurant.slug, domains: data.domains, platformDomain: env.platformDomain, origin: window.location.origin });
  const general = data.tokens.filter((t) => t.table_id === null);

  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast.success('URL copiada'); } catch { toast.error('Não foi possível copiar. Selecione e copie manualmente.'); }
  };
  const setTok = (id: string, patch: Partial<Tok>) => run(async () => { const { error: e } = await supabase.from('table_access_tokens').update(patch).eq('id', id); if (e) throw e; reload(); });
  const setTable = (id: string, patch: Partial<Tab>) => run(async () => { const { error: e } = await supabase.from('tables').update(patch).eq('id', id); if (e) throw e; reload(); });

  // Gira o código: cria um novo token e desativa os antigos (placa perdida/comprometida)
  const rotate = async (tb: Tab) => {
    if (!window.confirm(`Gerar um novo código para "${tb.label}"? O QR/NFC atual deixará de funcionar.`)) return;
    await run(async () => {
      const ins = await supabase.from('table_access_tokens').insert({ restaurant_id: restaurant.id, table_id: tb.id, target: 'table' });
      if (ins.error) throw ins.error;
      const oldIds = data.tokens.filter((t) => t.table_id === tb.id).map((t) => t.id);
      if (oldIds.length) {
        const off = await supabase.from('table_access_tokens').update({ is_active: false }).in('id', oldIds);
        if (off.error) throw off.error;
      }
      reload();
    }, 'Novo código gerado');
  };
  const delTable = async (tb: Tab) => {
    if (!window.confirm(`Excluir "${tb.label}" e seus códigos?`)) return;
    await run(async () => { const { error: e } = await supabase.from('tables').delete().eq('id', tb.id); if (e) throw e; reload(); }, 'Mesa excluída');
  };
  const delTok = async (t: Tok) => {
    if (!window.confirm('Excluir este código? O QR/NFC impresso deixará de funcionar.')) return;
    await run(async () => { const { error: e } = await supabase.from('table_access_tokens').delete().eq('id', t.id); if (e) throw e; reload(); }, 'Código excluído');
  };
  const editNfc = async (tb: Tab) => {
    const v = window.prompt('Identificador (UID) da etiqueta NFC desta mesa — deixe em branco para remover:', tb.nfc_uid ?? '');
    if (v === null) return;
    await setTable(tb.id, { nfc_uid: v.trim() || null });
  };
  const rename = async (tb: Tab) => {
    const v = window.prompt('Identificação da mesa:', tb.label);
    if (v === null || !v.trim()) return;
    await setTable(tb.id, { label: v.trim() });
  };

  const TokenRow = ({ t, caption }: { t: Tok; caption: string }) => {
    const url = urls.tokenUrl(t.token, 'qr');
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-neutral-50 p-2.5 text-xs">
        <Badge tone={t.is_active ? 'green' : 'gray'}>{t.is_active ? 'Ativo' : 'Desativado'}</Badge>
        <span className="min-w-0 flex-1 truncate font-mono text-neutral-600">…/t/{t.token.slice(0, 8)}…</span>
        <Toggle label="Código ativo" checked={t.is_active} onChange={(v) => setTok(t.id, { is_active: v })} />
        <IconButton label="Ver QR Code" onClick={() => setQr({ url, title: caption, caption })}><QrCode className="h-4 w-4" /></IconButton>
        <IconButton label="Copiar URL do QR" onClick={() => copy(url)}><Copy className="h-4 w-4" /></IconButton>
        <IconButton label="Copiar URL para gravar no NFC" onClick={() => copy(urls.tokenUrl(t.token, 'nfc'))}><Nfc className="h-4 w-4" /></IconButton>
        {t.table_id === null && <IconButton label="Excluir código" onClick={() => delTok(t)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>}
      </div>
    );
  };

  return (
    <>
      <PageHeader title="Mesas e QR Codes" desc="Cada placa tem um código aleatório e único: não dá para adivinhar ou falsificar o número de uma mesa. Use a URL “NFC” para gravar na etiqueta."
        actions={<><Button variant="secondary" onClick={() => setNewGeneral(true)}><Plus className="h-4 w-4" />Placa geral</Button><Button onClick={() => setNewTable(true)}><Plus className="h-4 w-4" />Nova mesa</Button></>} />

      <h2 className="mb-2 text-sm font-semibold">Placas gerais</h2>
      {general.length === 0 ? <p className="mb-6 text-sm text-neutral-500">Nenhuma. Crie uma para levar direto à página ou ao cardápio (balcão, vitrine, cartão).</p> : (
        <Card className="mb-6 divide-y divide-neutral-100">
          {general.map((t) => (
            <div key={t.id} className="space-y-2 p-3">
              <p className="text-sm font-medium">{t.label || TARGET[t.target]} <span className="font-normal text-neutral-400">→ {TARGET[t.target]}</span></p>
              <TokenRow t={t} caption={t.label || TARGET[t.target]} />
            </div>
          ))}
        </Card>
      )}

      <h2 className="mb-2 text-sm font-semibold">Mesas</h2>
      {data.tables.length === 0 ? (
        <Empty icon={<QrCode className="h-8 w-8" />} title="Nenhuma mesa" desc="Cadastre as mesas para gerar um QR Code individual para cada uma." action={<Button onClick={() => setNewTable(true)}><Plus className="h-4 w-4" />Nova mesa</Button>} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.tables.map((tb) => (
            <Card key={tb.id} className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <button className="truncate text-left font-medium hover:underline" onClick={() => rename(tb)} title="Renomear">{tb.label}</button>
                  <button className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-900" onClick={() => editNfc(tb)}><Nfc className="h-3 w-3" />{tb.nfc_uid ? `NFC: ${tb.nfc_uid}` : 'Associar etiqueta NFC'}</button>
                </div>
                <div className="flex items-center gap-1">
                  <Toggle label={`${tb.label} ativa`} checked={tb.is_active} onChange={(v) => setTable(tb.id, { is_active: v })} />
                  <IconButton label="Gerar novo código" onClick={() => rotate(tb)}><RefreshCw className="h-4 w-4" /></IconButton>
                  <IconButton label="Excluir mesa" onClick={() => delTable(tb)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
                </div>
              </div>
              {data.tokens.filter((t) => t.table_id === tb.id).map((t) => <TokenRow key={t.id} t={t} caption={tb.label} />)}
            </Card>
          ))}
        </div>
      )}

      <TableModal open={newTable} onClose={() => setNewTable(false)} restaurantId={restaurant.id} onDone={() => { setNewTable(false); reload(); }} />
      <GeneralModal open={newGeneral} onClose={() => setNewGeneral(false)} restaurantId={restaurant.id} onDone={() => { setNewGeneral(false); reload(); }} />
      <Modal open={!!qr} onClose={() => setQr(null)} title={qr?.title ?? ''}
        footer={qr ? <><Button variant="secondary" onClick={() => copy(qr.url)}><Copy className="h-4 w-4" />Copiar URL</Button><Button onClick={() => run(() => downloadQrPng(qr.url, `qr-${restaurant.slug}-${qr.caption}`, qr.caption))}><Download className="h-4 w-4" />Baixar PNG</Button></> : undefined}>
        {qr && <div className="flex flex-col items-center"><QrImage value={qr.url} size={240} /><p className="mt-3 break-all text-center text-xs text-neutral-500">{qr.url}</p></div>}
      </Modal>
    </>
  );
}

function TableModal({ open, onClose, onDone, restaurantId }: { open: boolean; onClose(): void; onDone(): void; restaurantId: string }) {
  const [label, setLabel] = useState('');
  const [count, setCount] = useState('1');
  const [nfc, setNfc] = useState('');
  const { run, busy } = useAction();
  const n = Math.min(Math.max(parseInt(count, 10) || 1, 1), 100);
  const save = async () => {
    const ok = await run(async () => {
      // "Mesa" + quantidade 10 → Mesa 1…Mesa 10 (cada uma com seu código aleatório)
      const labels = n > 1 ? Array.from({ length: n }, (_, i) => `${label.trim()} ${i + 1}`) : [label.trim()];
      const ins = await supabase.from('tables').insert(labels.map((l) => ({ restaurant_id: restaurantId, label: l, nfc_uid: n === 1 ? nfc.trim() || null : null }))).select('id');
      if (ins.error) throw ins.error;
      const tok = await supabase.from('table_access_tokens').insert((ins.data as { id: string }[]).map((t) => ({ restaurant_id: restaurantId, table_id: t.id, target: 'table' })));
      if (tok.error) throw tok.error;
      return true;
    }, n > 1 ? `${n} mesas criadas` : 'Mesa criada');
    if (ok) { setLabel(''); setCount('1'); setNfc(''); onDone(); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Nova mesa"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={!label.trim()} onClick={save}>Criar</Button></>}>
      <Field label="Identificação" hint={n > 1 ? `Serão criadas: ${label.trim() || 'Mesa'} 1 … ${label.trim() || 'Mesa'} ${n}` : 'Ex.: Mesa 7, Varanda 2, Balcão'}><Input value={label} maxLength={36} onChange={(e) => setLabel(e.target.value)} autoFocus /></Field>
      <Field label="Quantidade" hint="Crie várias de uma vez (máx. 100)."><Input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></Field>
      {n === 1 && <Field label="UID da etiqueta NFC (opcional)"><Input value={nfc} maxLength={64} onChange={(e) => setNfc(e.target.value)} /></Field>}
    </Modal>
  );
}

function GeneralModal({ open, onClose, onDone, restaurantId }: { open: boolean; onClose(): void; onDone(): void; restaurantId: string }) {
  const [target, setTarget] = useState<'home' | 'menu'>('menu');
  const [label, setLabel] = useState('');
  const { run, busy } = useAction();
  const save = async () => {
    const ok = await run(async () => {
      const r = await supabase.from('table_access_tokens').insert({ restaurant_id: restaurantId, table_id: null, target, label: label.trim() || null });
      if (r.error) throw r.error;
      return true;
    }, 'Código criado');
    if (ok) { setLabel(''); onDone(); }
  };
  return (
    <Modal open={open} onClose={onClose} title="Nova placa geral"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} onClick={save}>Criar</Button></>}>
      <Field label="Direciona para"><Select value={target} onChange={(e) => setTarget(e.target.value as 'home' | 'menu')}><option value="menu">Cardápio</option><option value="home">Página do restaurante</option></Select></Field>
      <Field label="Nome (opcional)" hint="Ex.: Balcão, Vitrine, Cartão de visita"><Input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} /></Field>
    </Modal>
  );
}
