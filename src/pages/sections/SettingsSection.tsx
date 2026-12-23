import { useState } from 'react';
import { Archive } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useData } from '../../lib/data';
import { centsToInput, isValidSlug, parseMoney } from '../../lib/utils';
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Textarea, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';
import { AuditList } from '../admin/AuditPage';

interface Sub { plan: string; price_cents: number; status: 'trial' | 'active' | 'past_due' | 'canceled'; billing_day: number | null; next_due_date: string | null; notes: string | null }
const EMPTY: Sub = { plan: 'basic', price_cents: 0, status: 'trial', billing_day: null, next_due_date: null, notes: '' };

export default function SettingsSection() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () => {
    const { data: s, error: e } = await supabase.from('subscriptions').select('plan, price_cents, status, billing_day, next_due_date, notes').eq('restaurant_id', restaurant.id).maybeSingle();
    if (e) throw e;
    return (s as Sub | null) ?? EMPTY;
  }, [restaurant.id]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  return <Form key={restaurant.id} initial={data} onSaved={reload} />;
}

function Form({ initial, onSaved }: { initial: Sub; onSaved(): void }) {
  const { restaurant, reload } = useManager();
  const nav = useNavigate();
  const [sub, setSub] = useState({ ...initial, price: centsToInput(initial.price_cents), notes: initial.notes ?? '', billing_day: initial.billing_day ? String(initial.billing_day) : '', next_due_date: initial.next_due_date ?? '' });
  const [slug, setSlug] = useState(restaurant.slug);
  const [status, setStatus] = useState(restaurant.status);
  const { run, busy } = useAction();

  const saveSub = () => run(async () => {
    const cents = parseMoney(sub.price || '0');
    if (cents === null) throw new Error('Mensalidade inválida.');
    const day = sub.billing_day ? Number(sub.billing_day) : null;
    if (day !== null && (!Number.isInteger(day) || day < 1 || day > 28)) throw new Error('Dia de cobrança deve ser entre 1 e 28.');
    const { error } = await supabase.from('subscriptions').upsert({
      restaurant_id: restaurant.id, plan: sub.plan.trim() || 'basic', price_cents: cents, status: sub.status,
      billing_day: day, next_due_date: sub.next_due_date || null, notes: sub.notes.trim() || null,
    }, { onConflict: 'restaurant_id' });
    if (error) throw error;
    onSaved();
  }, 'Plano e mensalidade salvos');

  const saveRestaurant = () => run(async () => {
    if (!isValidSlug(slug)) throw new Error('Slug inválido.');
    if (slug !== restaurant.slug && !window.confirm('Alterar o slug muda o endereço /r/slug e invalida QR Codes já impressos. Continuar?')) return;
    const { error } = await supabase.from('restaurants').update({ slug, status }).eq('id', restaurant.id);
    if (error) throw new Error(error.code === '23505' ? 'Este slug já está em uso.' : error.message);
    reload();
  }, 'Restaurante atualizado');

  const archive = async () => {
    if (!window.confirm(`Arquivar "${restaurant.name}"? A página sai do ar e os usuários perdem o acesso. Você poderá reativar depois.`)) return;
    await run(async () => {
      const { error } = await supabase.from('restaurants').update({ status: 'archived' }).eq('id', restaurant.id);
      if (error) throw error;
      nav('/admin/restaurantes');
    }, 'Restaurante arquivado');
  };

  return (
    <>
      <PageHeader title="Configurações" desc="Plano, mensalidade, status e endereço do restaurante (somente Super Admin)." />
      <div className="space-y-4">
        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold">Plano e mensalidade</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Plano"><Input value={sub.plan} maxLength={40} onChange={(e) => setSub({ ...sub, plan: e.target.value })} /></Field>
            <Field label="Mensalidade (R$)"><Input inputMode="decimal" value={sub.price} onChange={(e) => setSub({ ...sub, price: e.target.value })} /></Field>
            <Field label="Situação">
              <Select value={sub.status} onChange={(e) => setSub({ ...sub, status: e.target.value as Sub['status'] })}>
                <option value="trial">Em teste</option><option value="active">Ativa</option><option value="past_due">Em atraso</option><option value="canceled">Cancelada</option>
              </Select>
            </Field>
            <Field label="Dia de cobrança (1–28)"><Input inputMode="numeric" value={sub.billing_day} onChange={(e) => setSub({ ...sub, billing_day: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Próximo vencimento"><Input type="date" value={sub.next_due_date} onChange={(e) => setSub({ ...sub, next_due_date: e.target.value })} /></Field>
          </div>
          <Field label="Observações internas"><Textarea value={sub.notes} maxLength={1000} onChange={(e) => setSub({ ...sub, notes: e.target.value })} /></Field>
          <div className="flex justify-end"><Button loading={busy} onClick={saveSub}>Salvar plano</Button></div>
          <p className="text-xs text-neutral-500">Este registro é informativo: a cobrança em si não é processada pela plataforma.</p>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold">Restaurante</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Slug" hint="Define o endereço público /r/slug e os novos QR Codes."><Input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} /></Field>
            <Field label="Status">
              <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="active">Ativo</option><option value="inactive">Desativado</option><option value="archived">Arquivado</option>
              </Select>
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="secondary" onClick={archive}><Archive className="h-4 w-4" />Arquivar restaurante</Button>
            <Button loading={busy} onClick={saveRestaurant}>Salvar</Button>
          </div>
        </Card>

        <div>
          <h2 className="mb-2 text-sm font-semibold">Histórico de ações deste restaurante</h2>
          <AuditList restaurantId={restaurant.id} />
        </div>
      </div>
    </>
  );
}
