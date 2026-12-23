import { useState } from 'react';
import { Star } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatMoney, parseMoney, centsToInput } from '../../lib/utils';
import { Badge, Button, Card, Empty, ErrorBox, Input, Loading, PageHeader, Toggle, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';
import { useMenu, type Prod } from './Products';

export default function Featured() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useMenu(restaurant.id);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  return (
    <>
      <PageHeader title="Destaques e promoções" desc="Produtos em destaque aparecem no topo do cardápio. Defina um preço promocional para exibir o preço antigo riscado e a etiqueta “Promoção”." />
      {data.products.length === 0 ? <Empty icon={<Star className="h-8 w-8" />} title="Nenhum produto" desc="Cadastre produtos primeiro." /> : (
        <Card className="divide-y divide-neutral-100">
          {data.products.map((p) => <Row key={p.id + String(p.promo_price_cents)} p={p} onChanged={reload} />)}
        </Card>
      )}
    </>
  );
}

function Row({ p, onChanged }: { p: Prod; onChanged(): void }) {
  const [promo, setPromo] = useState(centsToInput(p.promo_price_cents));
  const { run, busy } = useAction();
  const dirty = promo.trim() !== centsToInput(p.promo_price_cents);

  const update = (patch: Record<string, unknown>, msg?: string) => run(async () => {
    const { error } = await supabase.from('products').update(patch).eq('id', p.id); if (error) throw error; onChanged();
  }, msg);
  const savePromo = () => {
    if (!promo.trim()) return update({ promo_price_cents: null }, 'Promoção removida');
    const c = parseMoney(promo);
    if (c === null || c >= p.price_cents) return void run(async () => { throw new Error('O preço promocional deve ser menor que o preço normal.'); });
    return update({ promo_price_cents: c }, 'Promoção salva');
  };

  return (
    <div className="flex flex-wrap items-center gap-3 p-3">
      <div className="min-w-0 flex-1 basis-48">
        <p className="truncate font-medium">{p.name} {p.promo_price_cents !== null && <Badge tone="green">Promoção</Badge>}</p>
        <p className="text-xs text-neutral-500">Preço normal: {formatMoney(p.price_cents)}</p>
      </div>
      <div className="flex items-center gap-2">
        <Input className="w-28" inputMode="decimal" placeholder="Promoção R$" value={promo} onChange={(e) => setPromo(e.target.value)} aria-label={`Preço promocional de ${p.name}`} />
        <Button size="sm" variant="secondary" loading={busy} disabled={!dirty} onClick={savePromo}>Salvar</Button>
      </div>
      <label className="flex items-center gap-2 text-xs text-neutral-600"><Toggle label={`${p.name} em destaque`} checked={p.is_featured} onChange={(v) => update({ is_featured: v })} />Destaque</label>
      <label className="flex items-center gap-2 text-xs text-neutral-600"><Toggle label={`${p.name} disponível`} checked={p.is_available} onChange={(v) => update({ is_available: v })} />Disponível</label>
    </div>
  );
}
