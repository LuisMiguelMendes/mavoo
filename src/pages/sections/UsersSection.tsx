import { useState } from 'react';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { PERMS, type Perm } from '../../lib/types';
import { Badge, Button, Card, Empty, ErrorBox, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Toggle, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';

interface U { id: string; user_id: string; email: string; role: 'admin' | 'staff'; permissions: Record<string, boolean>; active: boolean }

export default function UsersSection() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.rpc('list_restaurant_users', { p_restaurant_id: restaurant.id })) as U[], [restaurant.id]);
  const [editing, setEditing] = useState<Partial<U> | null>(null);
  const { run } = useAction();

  const toggle = (u: U) => run(async () => { const { error: e } = await supabase.from('restaurant_users').update({ active: !u.active }).eq('id', u.id); if (e) throw e; reload(); });
  const remove = async (u: U) => {
    if (!window.confirm(`Remover o acesso de ${u.email}?`)) return;
    await run(async () => { const { error: e } = await supabase.from('restaurant_users').delete().eq('id', u.id); if (e) throw e; reload(); }, 'Acesso removido');
  };

  return (
    <>
      <PageHeader title="Usuários" desc="Quem pode entrar no painel deste restaurante. O administrador tem acesso total; o funcionário só às áreas que você marcar."
        actions={<Button disabled={loading || !!error} onClick={() => setEditing({ role: data?.length ? 'staff' : 'admin', permissions: {} })}><Plus className="h-4 w-4" />{data?.length ? 'Vincular usuário' : 'Vincular proprietário'}</Button>} />
      <p className="mb-4 rounded-lg bg-neutral-100 p-3 text-xs text-neutral-600">A pessoa precisa primeiro criar a conta na tela de login (“Criar conta”). Depois, vincule o e-mail aqui.</p>
      {!loading && !error && !data?.some((u) => u.role === 'admin' && u.active) && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Este restaurante ainda não tem um administrador ativo. Para o proprietário acessar todas as áreas, inclusive Identidade visual, edite o acesso dele para <strong>Administrador</strong>. Funcionários podem receber apenas permissões específicas.
        </p>
      )}
      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data?.length ? (
        <Empty icon={<Users className="h-8 w-8" />} title="Nenhum usuário vinculado" desc="Vincule o dono do restaurante para ele acessar o painel." />
      ) : (
        <Card className="divide-y divide-neutral-100">
          {data.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{u.email}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                  <Badge tone={u.role === 'admin' ? 'blue' : 'gray'}>{u.role === 'admin' ? 'Administrador' : 'Funcionário'}</Badge>
                  {u.role === 'staff' && (PERMS.filter((p) => u.permissions?.[p.key]).map((p) => p.label.split(' ')[0]).join(', ') || 'sem permissões')}
                </p>
              </div>
              <Toggle label={`${u.email} ativo`} checked={u.active} onChange={() => toggle(u)} />
              <IconButton label="Editar" onClick={() => setEditing(u)}><Pencil className="h-4 w-4" /></IconButton>
              <IconButton label="Remover" onClick={() => remove(u)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
            </div>
          ))}
        </Card>
      )}
      {editing && <UserModal initial={editing} restaurantId={restaurant.id} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function UserModal({ initial, restaurantId, onClose, onSaved }: { initial: Partial<U>; restaurantId: string; onClose(): void; onSaved(): void }) {
  const [email, setEmail] = useState(initial.email ?? '');
  const [role, setRole] = useState<'admin' | 'staff'>(initial.role ?? 'admin');
  const [perms, setPerms] = useState<Record<string, boolean>>(initial.permissions ?? {});
  const { run, busy } = useAction();
  const save = async () => {
    const ok = await run(async () => {
      const { error } = await supabase.rpc('add_restaurant_user', {
        p_restaurant_id: restaurantId, p_email: email.trim(), p_role: role,
        p_permissions: role === 'staff' ? Object.fromEntries(PERMS.map((p) => [p.key, perms[p.key] === true])) : {},
      });
      if (error) throw new Error(error.message);
      return true;
    }, 'Usuário salvo');
    if (ok) onSaved();
  };
  return (
    <Modal open onClose={onClose} title={initial.id ? 'Editar usuário' : 'Vincular usuário'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={!email.trim()} onClick={save}>Salvar</Button></>}>
      <Field label="E-mail da conta"><Input type="email" value={email} disabled={!!initial.id} onChange={(e) => setEmail(e.target.value)} autoFocus={!initial.id} /></Field>
      <Field label="Perfil"><Select value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'staff')}><option value="admin">Administrador / proprietário (acesso total, inclusive identidade visual)</option><option value="staff">Funcionário (somente permissões escolhidas)</option></Select></Field>
      {role === 'staff' && (
        <div>
          <span className="mb-2 block text-xs font-medium tracking-wide text-neutral-600">Pode acessar</span>
          <div className="space-y-2">
            {PERMS.map((p) => (
              <label key={p.key} className="flex items-center justify-between gap-3 text-sm">{p.label}<Toggle label={p.label} checked={perms[p.key as Perm] === true} onChange={(v) => setPerms({ ...perms, [p.key]: v })} /></label>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
