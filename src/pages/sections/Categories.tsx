import { useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { moveId } from '../../lib/utils';
import { must, saveOrder, useData } from '../../lib/data';
import { Button, Card, Empty, ErrorBox, Field, IconButton, Input, Loading, Modal, PageHeader, Textarea, Toggle, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';

interface Cat { id: string; name: string; description: string | null; position: number; is_active: boolean }

export default function Categories() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.from('categories').select('id, name, description, position, is_active').eq('restaurant_id', restaurant.id).order('position').order('created_at')) as Cat[], [restaurant.id]);
  const [editing, setEditing] = useState<Partial<Cat> | null>(null);
  const { run } = useAction();

  const move = (id: string, dir: -1 | 1) => run(async () => { await saveOrder('categories', moveId((data ?? []).map((c) => c.id), id, dir)); reload(); });
  const toggle = (c: Cat) => run(async () => { const { error: e } = await supabase.from('categories').update({ is_active: !c.is_active }).eq('id', c.id); if (e) throw e; reload(); });
  const remove = async (c: Cat) => {
    if (!window.confirm(`Excluir a categoria "${c.name}"? Os produtos dela ficarão sem categoria.`)) return;
    await run(async () => { const { error: e } = await supabase.from('categories').delete().eq('id', c.id); if (e) throw e; reload(); }, 'Categoria excluída');
  };

  return (
    <>
      <PageHeader title="Categorias" desc="Organize o cardápio em seções (Entradas, Bebidas…). A ordem aqui é a ordem na página."
        actions={<Button onClick={() => setEditing({})}><Plus className="h-4 w-4" />Nova categoria</Button>} />
      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data?.length ? (
        <Empty icon={<Tags className="h-8 w-8" />} title="Nenhuma categoria" desc="Crie a primeira categoria para começar o cardápio." action={<Button onClick={() => setEditing({})}><Plus className="h-4 w-4" />Nova categoria</Button>} />
      ) : (
        <Card className="divide-y divide-neutral-100">
          {data.map((c, i) => (
            <div key={c.id} className="flex items-center gap-3 p-3">
              <div className="flex flex-col">
                <IconButton label="Subir" disabled={i === 0} onClick={() => move(c.id, -1)}><ArrowUp className="h-4 w-4" /></IconButton>
                <IconButton label="Descer" disabled={i === data.length - 1} onClick={() => move(c.id, 1)}><ArrowDown className="h-4 w-4" /></IconButton>
              </div>
              <div className="min-w-0 flex-1">
                <p className={c.is_active ? 'font-medium' : 'font-medium text-neutral-400 line-through'}>{c.name}</p>
                {c.description && <p className="truncate text-xs text-neutral-500">{c.description}</p>}
              </div>
              <Toggle label={`Categoria ${c.name} visível`} checked={c.is_active} onChange={() => toggle(c)} />
              <IconButton label="Editar" onClick={() => setEditing(c)}><Pencil className="h-4 w-4" /></IconButton>
              <IconButton label="Excluir" onClick={() => remove(c)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
            </div>
          ))}
        </Card>
      )}
      {editing && <CatModal initial={editing} nextPosition={data?.length ?? 0} restaurantId={restaurant.id} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function CatModal({ initial, nextPosition, restaurantId, onClose, onSaved }: { initial: Partial<Cat>; nextPosition: number; restaurantId: string; onClose(): void; onSaved(): void }) {
  const [name, setName] = useState(initial.name ?? '');
  const [description, setDescription] = useState(initial.description ?? '');
  const { run, busy } = useAction();
  const save = async () => {
    const ok = await run(async () => {
      const row = { name: name.trim(), description: description.trim() || null };
      const r = initial.id
        ? await supabase.from('categories').update(row).eq('id', initial.id)
        : await supabase.from('categories').insert({ ...row, restaurant_id: restaurantId, position: nextPosition });
      if (r.error) throw r.error;
      return true;
    }, 'Categoria salva');
    if (ok) onSaved();
  };
  return (
    <Modal open onClose={onClose} title={initial.id ? 'Editar categoria' : 'Nova categoria'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={!name.trim()} onClick={save}>Salvar</Button></>}>
      <Field label="Nome"><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      <Field label="Descrição (opcional)"><Textarea value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} className="min-h-[72px]" /></Field>
    </Modal>
  );
}
