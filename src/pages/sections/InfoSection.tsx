import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useData } from '../../lib/data';
import { DAYS, isValidTime, sanitizeHours, type DayKey, type OpeningHours } from '../../lib/hours';
import type { SettingsRow } from '../../lib/types';
import { normalizeWhatsapp, safeUrl } from '../../lib/utils';
import { Button, Card, ErrorBox, Field, IconButton, Input, Loading, PageHeader, Select, Textarea, Toggle, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';

const EMPTY: SettingsRow = { address: '', maps_url: '', whatsapp: '', google_review_url: '', timezone: 'America/Sao_Paulo', currency: 'BRL', opening_hours: {}, menu_source: 'mavoo', external_menu_url: null };
const ZONES = ['America/Sao_Paulo', 'America/Manaus', 'America/Rio_Branco', 'America/Noronha', 'America/Fortaleza', 'America/Cuiaba', 'America/Bahia', 'Europe/Lisbon', 'America/New_York', 'UTC'];

export default function InfoSection() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () => {
    const { data: s, error: e } = await supabase.from('restaurant_settings').select('*').eq('restaurant_id', restaurant.id).maybeSingle();
    if (e) throw e;
    return { ...EMPTY, ...(s ?? {}) } as SettingsRow;
  }, [restaurant.id]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  return <Form key={restaurant.id} initial={data} onSaved={reload} />;
}

function Form({ initial, onSaved }: { initial: SettingsRow; onSaved(): void }) {
  const { restaurant, reload } = useManager();
  const [name, setName] = useState(restaurant.name);
  const [description, setDescription] = useState(restaurant.description ?? '');
  const [s, setS] = useState<SettingsRow>(initial);
  const [hours, setHours] = useState<OpeningHours>(initial.opening_hours ?? {});
  const [wa, setWa] = useState(initial.whatsapp ?? '');
  const { run, busy } = useAction();

  const save = () => run(async () => {
    if (name.trim().length < 2) throw new Error('Informe o nome do estabelecimento.');
    const phone = wa.trim() ? normalizeWhatsapp(wa) : null;
    if (wa.trim() && !phone) throw new Error('WhatsApp inválido. Use DDD + número.');
    for (const [label, v] of [['Google Maps', s.maps_url], ['Avaliação do Google', s.google_review_url]] as const) {
      if (v && !safeUrl(v)) throw new Error(`Link de ${label} inválido (use http:// ou https://).`);
    }
    if (s.menu_source === 'external' && (!safeUrl(s.external_menu_url) || !s.external_menu_url?.trim().toLowerCase().startsWith('https://')))
      throw new Error('Informe o link HTTPS do cardápio próprio.');
    for (const ivs of Object.values(hours)) for (const i of ivs ?? []) {
      if (!isValidTime(i.open) || !isValidTime(i.close)) throw new Error('Há horários inválidos (use HH:MM).');
    }
    const a = await supabase.from('restaurants').update({ name: name.trim(), description: description.trim() || null }).eq('id', restaurant.id);
    if (a.error) throw a.error;
    const b = await supabase.from('restaurant_settings').upsert({
      restaurant_id: restaurant.id, address: s.address?.trim() || null, maps_url: s.maps_url?.trim() || null,
      whatsapp: phone, google_review_url: s.google_review_url?.trim() || null, timezone: s.timezone,
      opening_hours: sanitizeHours(hours), menu_source: s.menu_source,
      external_menu_url: s.menu_source === 'external' ? s.external_menu_url?.trim() || null : null,
    });
    if (b.error) throw b.error;
    reload(); onSaved();
  }, 'Informações salvas');

  const setDay = (d: DayKey, fn: (ivs: { open: string; close: string }[]) => { open: string; close: string }[]) =>
    setHours((h) => ({ ...h, [d]: fn(h[d] ?? []) }));

  return (
    <>
      <PageHeader title="Informações" desc="Dados exibidos no cabeçalho da página pública." actions={<Button loading={busy} onClick={save}>Salvar</Button>} />
      <div className="space-y-4">
        <Card className="space-y-4 p-5">
          <Field label="Nome"><Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Descrição" hint={`${description.length}/1000`}><Textarea value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} /></Field>
          <Field label="Endereço"><Input value={s.address ?? ''} maxLength={300} onChange={(e) => setS({ ...s, address: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Link do Google Maps"><Input value={s.maps_url ?? ''} placeholder="https://maps.app.goo.gl/..." onChange={(e) => setS({ ...s, maps_url: e.target.value })} /></Field>
            <Field label="WhatsApp" hint="Com DDD. Ex.: (31) 99999-8888"><Input inputMode="tel" value={wa} onChange={(e) => setWa(e.target.value)} /></Field>
            <Field label="Link de avaliação do Google" className="sm:col-span-2" hint="Clientes satisfeitos são levados para avaliar no Google."><Input value={s.google_review_url ?? ''} placeholder="https://g.page/r/.../review" onChange={(e) => setS({ ...s, google_review_url: e.target.value })} /></Field>
            <Field label="Fuso horário"><Select value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })}>{ZONES.map((z) => <option key={z}>{z}</option>)}</Select></Field>
          </div>
          <div className="border-t border-neutral-100 pt-4">
            <Field label="Cardápio da página inicial" hint="A página inicial do Mavoo continua como seu linktree. O botão principal pode abrir o cardápio do Mavoo ou o seu cardápio atual em outro site.">
              <Select value={s.menu_source} onChange={(e) => setS({ ...s, menu_source: e.target.value as SettingsRow['menu_source'], external_menu_url: e.target.value === 'mavoo' ? null : s.external_menu_url })}>
                <option value="mavoo">Usar o cardápio criado no Mavoo</option>
                <option value="external">Abrir meu cardápio próprio</option>
              </Select>
            </Field>
            {s.menu_source === 'external' && <Field className="mt-3" label="Link do seu cardápio" hint="Use um endereço HTTPS. Os pedidos pela comanda do Mavoo ficam indisponíveis enquanto o cardápio externo estiver selecionado.">
              <Input type="url" inputMode="url" value={s.external_menu_url ?? ''} placeholder="https://seusite.com.br/cardapio" onChange={(e) => setS({ ...s, external_menu_url: e.target.value })} />
            </Field>}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold">Horário de funcionamento</h2>
          <p className="mb-3 text-xs text-neutral-500">O status “Aberto/Fechado” é calculado automaticamente. Para horários que passam da meia-noite, use por exemplo 18:00–02:00.</p>
          <div className="divide-y divide-neutral-100">
            {DAYS.map(({ key, label }) => {
              const ivs = hours[key] ?? [];
              return (
                <div key={key} className="flex flex-wrap items-center gap-3 py-2.5">
                  <div className="flex w-40 items-center gap-3">
                    <Toggle label={`${label} aberto`} checked={ivs.length > 0} onChange={(v) => setDay(key, () => (v ? [{ open: '11:00', close: '23:00' }] : []))} />
                    <span className="text-sm">{label}</span>
                  </div>
                  {ivs.length === 0 ? <span className="text-xs text-neutral-400">Fechado</span> : (
                    <div className="flex flex-1 flex-wrap gap-2">
                      {ivs.map((iv, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <input type="time" aria-label="Abre" value={iv.open} onChange={(e) => setDay(key, (a) => a.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)))} className="h-9 rounded-lg border border-neutral-200 px-2 text-sm" />
                          <span className="text-neutral-400">–</span>
                          <input type="time" aria-label="Fecha" value={iv.close} onChange={(e) => setDay(key, (a) => a.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))} className="h-9 rounded-lg border border-neutral-200 px-2 text-sm" />
                          <IconButton label="Remover intervalo" onClick={() => setDay(key, (a) => a.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></IconButton>
                        </div>
                      ))}
                      <IconButton label="Adicionar intervalo" onClick={() => setDay(key, (a) => [...a, { open: '18:00', close: '23:00' }])}><Plus className="h-4 w-4" /></IconButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </>
  );
}
