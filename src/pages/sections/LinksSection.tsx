import { useState } from 'react';
import { ArrowDown, ArrowUp, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, saveOrder, useData } from '../../lib/data';
import { LINK_KINDS } from '../../lib/types';
import { moveId, normalizeWhatsapp, safeUrl, whatsappUrl } from '../../lib/utils';
import { Badge, Button, Card, Empty, ErrorBox, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Toggle, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';

interface L { id: string; kind: string; label: string; url: string; position: number; is_active: boolean }
const kindLabel = (k: string) => LINK_KINDS.find((x) => x.key === k)?.label ?? k;

export default function LinksSection() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.from('restaurant_links').select('id, kind, label, url, position, is_active').eq('restaurant_id', restaurant.id).order('position')) as L[], [restaurant.id]);
  const [editing, setEditing] = useState<Partial<L> | null>(null);
  const { run } = useAction();

  const move = (id: string, dir: -1 | 1) => run(async () => { await saveOrder('restaurant_links', moveId((data ?? []).map((l) => l.id), id, dir)); reload(); });
  const toggle = (l: L) => run(async () => { const { error: e } = await supabase.from('restaurant_links').update({ is_active: !l.is_active }).eq('id', l.id); if (e) throw e; reload(); });
  const remove = async (l: L) => {
    if (!window.confirm(`Excluir o link "${l.label}"?`)) return;
    await run(async () => { const { error: e } = await supabase.from('restaurant_links').delete().eq('id', l.id); if (e) throw e; reload(); }, 'Link excluído');
  };

  return (
    <>
      <PageHeader title="Links e redes sociais" desc="Botões exibidos na página pública, na ordem abaixo."
        actions={<Button onClick={() => setEditing({ kind: 'instagram' })}><Plus className="h-4 w-4" />Novo link</Button>} />
      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data?.length ? (
        <Empty icon={<Link2 className="h-8 w-8" />} title="Nenhum link" desc="Adicione Instagram, WhatsApp, TikTok, site e mais." action={<Button onClick={() => setEditing({ kind: 'instagram' })}><Plus className="h-4 w-4" />Novo link</Button>} />
      ) : (
        <Card className="divide-y divide-neutral-100">
          {data.map((l, i) => (
            <div key={l.id} className="flex items-center gap-3 p-3">
              <div className="flex flex-col">
                <IconButton label="Subir" disabled={i === 0} onClick={() => move(l.id, -1)}><ArrowUp className="h-4 w-4" /></IconButton>
                <IconButton label="Descer" disabled={i === data.length - 1} onClick={() => move(l.id, 1)}><ArrowDown className="h-4 w-4" /></IconButton>
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">{l.label} <Badge>{kindLabel(l.kind)}</Badge></p>
                <p className="truncate text-xs text-neutral-500">{l.url}</p>
              </div>
              <Toggle label={`${l.label} visível`} checked={l.is_active} onChange={() => toggle(l)} />
              <IconButton label="Editar" onClick={() => setEditing(l)}><Pencil className="h-4 w-4" /></IconButton>
              <IconButton label="Excluir" onClick={() => remove(l)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
            </div>
          ))}
        </Card>
      )}
      {editing && <LinkModal initial={editing} next={data?.length ?? 0} restaurantId={restaurant.id} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function LinkModal({ initial, next, restaurantId, onClose, onSaved }: { initial: Partial<L>; next: number; restaurantId: string; onClose(): void; onSaved(): void }) {
  const [kind, setKind] = useState(initial.kind ?? 'custom');
  const [label, setLabel] = useState(initial.label ?? '');
  const [url, setUrl] = useState(initial.url ?? '');
  const { run, busy } = useAction();
  const meta = LINK_KINDS.find((k) => k.key === kind);

  const save = async () => {
    const ok = await run(async () => {
      let finalUrl = url.trim();
      // WhatsApp: aceita só o número e converte para wa.me
      if (kind === 'whatsapp' && !/^https?:\/\//i.test(finalUrl)) {
        const d = normalizeWhatsapp(finalUrl);
        if (!d) throw new Error('Número de WhatsApp inválido.');
        finalUrl = whatsappUrl(d);
      }
      if (!/^https?:\/\//i.test(finalUrl) && /^[\w.-]+\.[a-z]{2,}/i.test(finalUrl)) finalUrl = `https://${finalUrl}`;
      const safe = safeUrl(finalUrl);
      if (!safe) throw new Error('Endereço inválido. Use um link http:// ou https://.');
      const row = { kind, label: label.trim() || meta?.label || 'Link', url: safe };
      const r = initial.id
        ? await supabase.from('restaurant_links').update(row).eq('id', initial.id)
        : await supabase.from('restaurant_links').insert({ ...row, restaurant_id: restaurantId, position: next });
      if (r.error) throw r.error;
      return true;
    }, 'Link salvo');
    if (ok) onSaved();
  };

  return (
    <Modal open onClose={onClose} title={initial.id ? 'Editar link' : 'Novo link'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={!url.trim()} onClick={save}>Salvar</Button></>}>
      <Field label="Tipo"><Select value={kind} onChange={(e) => { setKind(e.target.value); if (!label) setLabel(''); }}>{LINK_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select></Field>
      <Field label="Texto do botão" hint={`Padrão: ${meta?.label}`}><Input value={label} maxLength={60} placeholder={meta?.label} onChange={(e) => setLabel(e.target.value)} /></Field>
      <Field label={kind === 'whatsapp' ? 'Número ou link' : 'Endereço (URL)'}><Input value={url} placeholder={kind === 'whatsapp' ? '(31) 99999-8888' : meta?.placeholder} onChange={(e) => setUrl(e.target.value)} /></Field>
    </Modal>
  );
}
