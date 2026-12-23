import { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardList, MapPin, Phone, RefreshCw, Utensils, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { formatMoney } from '../../lib/utils';
import { Badge, Button, Card, Empty, ErrorBox, Loading, Modal, PageHeader, Toggle, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';

type OrderStatus = 'new' | 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
interface OrderItem { id: string; product_id: string | null; product_name: string; options: { name: string; kind: string; price_cents: number }[]; note: string | null; quantity: number; unit_price_cents: number; line_total_cents: number; preparation_started_at: string | null; ready_at: string | null }
interface Order { id: string; order_number: number; customer_name: string; customer_phone: string; fulfillment: 'dine_in' | 'pickup' | 'delivery'; delivery_address: string | null; table_label: string | null; origin: 'menu' | 'table'; status: OrderStatus; total_cents: number; created_at: string; updated_at: string; order_items: OrderItem[] }
interface FulfillmentSettings { dine_in_enabled: boolean; pickup_enabled: boolean; delivery_enabled: boolean; delivery_fee_cents: number }

const STATUS: Record<OrderStatus, { label: string; tone: 'gray' | 'blue' | 'amber' | 'green' | 'red' }> = {
  new: { label: 'Novo', tone: 'blue' }, confirmed: { label: 'Confirmado', tone: 'amber' }, preparing: { label: 'Em preparo', tone: 'amber' },
  ready: { label: 'Pronto', tone: 'green' }, completed: { label: 'Concluído', tone: 'gray' }, cancelled: { label: 'Cancelado', tone: 'red' },
};
const NEXT: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  new: { status: 'confirmed', label: 'Confirmar pedido' }, confirmed: { status: 'preparing', label: 'Iniciar preparo' },
  preparing: { status: 'ready', label: 'Marcar pronto' }, ready: { status: 'completed', label: 'Concluir' },
};
const FULFILLMENT = { dine_in: 'Na mesa', pickup: 'Retirada', delivery: 'Entrega' };

export default function OrdersSection() {
  const { restaurant, can } = useManager();
  const canSeeMenu = can('menu');
  const [selected, setSelected] = useState<Order | null>(null);
  const [activeTab, setActiveTab] = useState<'orders' | 'metrics'>('orders');
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [fulfillment, setFulfillment] = useState<FulfillmentSettings>({ dine_in_enabled: true, pickup_enabled: true, delivery_enabled: false, delivery_fee_cents: 0 });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [menuSource, setMenuSource] = useState<'mavoo' | 'external'>('mavoo');
  const { data, loading, error, reload } = useData(async () => must(await supabase.from('orders')
    .select('id, order_number, customer_name, customer_phone, fulfillment, delivery_address, table_label, origin, status, total_cents, created_at, updated_at, order_items(id, product_id, product_name, options, note, quantity, unit_price_cents, line_total_cents, preparation_started_at, ready_at)')
    .eq('restaurant_id', restaurant.id).order('created_at', { ascending: false }).limit(500)) as unknown as Order[], [restaurant.id]);
  const { data: menuProducts = [] } = useData(async () => {
    if (!canSeeMenu) return [] as { id: string; name: string; is_available: boolean }[];
    const { data: rows, error: productsError } = await supabase.from('products').select('id,name,is_available').eq('restaurant_id', restaurant.id);
    if (productsError) return [] as { id: string; name: string; is_available: boolean }[];
    return rows as { id: string; name: string; is_available: boolean }[];
  }, [restaurant.id, canSeeMenu]);
  const { run, busy } = useAction();

  useEffect(() => {
    let alive = true;
    void supabase.from('restaurant_order_settings').select('dine_in_enabled,pickup_enabled,delivery_enabled,delivery_fee_cents').eq('restaurant_id', restaurant.id).maybeSingle().then(({ data }) => {
      if (alive) {
        if (data) setFulfillment(data as FulfillmentSettings);
        setSettingsLoaded(true);
      }
    });
    void supabase.from('restaurant_settings').select('menu_source').eq('restaurant_id', restaurant.id).maybeSingle().then(({ data }) => {
      if (alive && data?.menu_source === 'external') setMenuSource('external');
    });
    return () => { alive = false; };
  }, [restaurant.id]);
  const saveFulfillment = async (next: FulfillmentSettings) => {
    if (!next.dine_in_enabled && !next.pickup_enabled && !next.delivery_enabled) return;
    setFulfillment(next);
    await run(async () => {
      const { error: saveError } = await supabase.from('restaurant_order_settings').upsert({ restaurant_id: restaurant.id, ...next });
      if (saveError) throw saveError;
      return true;
    }, 'Formas de recebimento atualizadas');
  };

  useEffect(() => {
    const channel = supabase.channel(`orders:${restaurant.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `restaurant_id=eq.${restaurant.id}` }, () => reload())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items', filter: `restaurant_id=eq.${restaurant.id}` }, () => reload())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [restaurant.id, reload]);

  const orders = data ?? [];
  const availableMenuProducts = menuProducts ?? [];
  const visible = filter === 'open' ? orders.filter((o) => !['completed', 'cancelled'].includes(o.status)) : orders;
  const analytics = useMemo(() => {
    const completed = orders.filter((order) => order.status === 'completed');
    const open = orders.filter((order) => ['new', 'confirmed', 'preparing', 'ready'].includes(order.status));
    const cancelled = orders.filter((order) => order.status === 'cancelled');
    const itemCounts = new Map<string, number>();
    const itemPrep = new Map<string, { totalMinutes: number; samples: number }>();
    const productNames = new Map(availableMenuProducts.map((product) => [product.id, product.name]));
    for (const order of orders) {
      if (order.status !== 'cancelled') for (const item of order.order_items ?? []) {
        const key = item.product_id ?? `snapshot:${item.product_name}`;
        productNames.set(key, item.product_name);
        itemCounts.set(key, (itemCounts.get(key) ?? 0) + item.quantity);
        if (item.preparation_started_at && item.ready_at) {
          const minutes = Math.max(0, (Date.parse(item.ready_at) - Date.parse(item.preparation_started_at)) / 60_000);
          const previous = itemPrep.get(key) ?? { totalMinutes: 0, samples: 0 };
          itemPrep.set(key, { totalMinutes: previous.totalMinutes + minutes, samples: previous.samples + 1 });
        }
      }
    }
    const products = [...productNames].map(([key, name]) => ({ key, name, units: itemCounts.get(key) ?? 0, prep: itemPrep.get(key) ?? null }));
    const best = [...products].filter((product) => product.units > 0).sort((a, b) => b.units - a.units).slice(0, 5);
    const least = [...products].sort((a, b) => a.units - b.units).slice(0, 5);
    const completedTotal = completed.reduce((sum, order) => sum + order.total_cents, 0);
    const openTotal = open.reduce((sum, order) => sum + order.total_cents, 0);
    const recentDays = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() - (6 - i));
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      return { key, label: date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''), value: completed.filter((order) => {
        const created = new Date(order.updated_at);
        return created.getFullYear() === date.getFullYear() && created.getMonth() === date.getMonth() && created.getDate() === date.getDate();
      }).reduce((sum, order) => sum + order.total_cents, 0) };
    });
    return { completed, open, cancelled, products, best, least, completedTotal, openTotal, averageTicket: completed.length ? Math.round(completedTotal / completed.length) : 0, cancelRate: orders.length ? Math.round(cancelled.length / orders.length * 100) : 0, recentDays };
  }, [orders, availableMenuProducts]);
  const changeStatus = async (order: Order, status: OrderStatus) => {
    const ok = await run(async () => {
      const { error: e } = await supabase.rpc('set_order_status', { p_order_id: order.id, p_status: status });
      if (e) throw e;
      reload();
      return true;
    }, status === 'cancelled' ? 'Pedido cancelado' : 'Pedido atualizado');
    if (ok) setSelected(null);
  };
  const changeItemPreparation = async (itemId: string, action: 'start' | 'ready') => {
    await run(async () => {
      const { data: result, error: updateError } = await supabase.rpc('set_order_item_preparation_status', { p_order_item_id: itemId, p_action: action });
      if (updateError) throw updateError;
      const updated = result as { order_status: OrderStatus; item_id: string; preparation_started_at: string | null; ready_at: string | null };
      setSelected((current) => current ? { ...current, status: updated.order_status, order_items: current.order_items.map((item) => item.id === itemId ? { ...item, preparation_started_at: updated.preparation_started_at, ready_at: updated.ready_at } : item) } : current);
      reload();
      return true;
    }, action === 'start' ? 'Preparo iniciado' : 'Prato marcado como pronto');
  };

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  return <div className="orders-glass-scene">
    <PageHeader title="Pedidos" desc="Receba e acompanhe pedidos enviados exclusivamente pelos QR Codes das mesas."
      actions={<Button variant="secondary" onClick={reload}><RefreshCw className="h-4 w-4" />Atualizar</Button>} />
    <div className="orders-glass-tabs mb-5 flex w-fit gap-1 rounded-xl p-1" role="tablist" aria-label="Pedidos e métricas">
      <button id="orders-tab" type="button" role="tab" aria-selected={activeTab === 'orders'} aria-controls="orders-panel" onClick={() => setActiveTab('orders')}
        className={`orders-glass-tab rounded-lg px-4 py-2 text-sm font-medium transition-colors ${activeTab === 'orders' ? 'orders-glass-tab-active' : 'orders-glass-tab-idle'}`}>Pedidos</button>
      <button id="metrics-tab" type="button" role="tab" aria-selected={activeTab === 'metrics'} aria-controls="metrics-panel" onClick={() => setActiveTab('metrics')}
        className={`orders-glass-tab rounded-lg px-4 py-2 text-sm font-medium transition-colors ${activeTab === 'metrics' ? 'orders-glass-tab-active' : 'orders-glass-tab-idle'}`}>Métricas</button>
    </div>
    {activeTab === 'metrics' ? <section id="metrics-panel" role="tabpanel" aria-labelledby="metrics-tab" className="orders-analytics space-y-5">
      <p className="text-xs text-neutral-500">Análise dos até 500 pedidos mais recentes.</p>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <Metric label="Pedidos concluídos" value={analytics.completed.length} />
        <Metric label="Valor concluído" value={formatMoney(analytics.completedTotal)} />
        <Metric label="Ticket médio" value={formatMoney(analytics.averageTicket)} />
        <Metric label="Em atendimento" value={formatMoney(analytics.openTotal)} />
        <Metric label="Cancelados" value={`${analytics.cancelled.length} · ${analytics.cancelRate}%`} />
      </div>
      <Card className="orders-glass-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[.12em] text-neutral-500">Financeiro</p><h2 className="mt-1 text-lg font-semibold">Vendas concluídas · últimos 7 dias</h2></div><p className="text-xs text-neutral-500">Valor dos pedidos marcados como concluídos</p></div>
        <div className="mt-6 grid h-44 grid-cols-7 items-end gap-2 sm:gap-4" role="img" aria-label="Valor diário dos pedidos concluídos nos últimos sete dias">
          {analytics.recentDays.map((day) => {
            const maxDay = Math.max(1, ...analytics.recentDays.map((item) => item.value));
            const height = day.value ? Math.max(8, day.value / maxDay * 100) : 0;
            return <div key={day.key} className="flex h-full min-w-0 flex-col items-center justify-end gap-2" title={`${day.label}: ${formatMoney(day.value)}`}>
              <span className="max-w-full truncate text-[10px] text-neutral-500 sm:text-xs">{day.value ? formatMoney(day.value) : '—'}</span>
              <div className="flex h-full w-full items-end"><div className="orders-glass-bar w-full rounded-t-lg" style={{ height: `${height}%` }} /></div>
              <span className="text-[10px] capitalize text-neutral-500 sm:text-xs">{day.label}</span>
            </div>;
          })}
        </div>
        <p className="mt-4 text-xs text-neutral-500">Este SaaS não registra pagamentos. Os valores são totais dos pedidos e não substituem a conferência do caixa.</p>
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
        <ProductRanking title="Mais pedidos" detail="Unidades em pedidos não cancelados" products={analytics.best} mode="high" />
        <ProductRanking title="Menos pedidos" detail={canSeeMenu ? 'Inclui pratos do cardápio sem vendas no histórico carregado' : 'Entre os pratos vistos nos pedidos carregados'} products={analytics.least} mode="low" />
      </div>
      <Card className="orders-glass-surface overflow-hidden">
        <div className="border-b border-white/50 px-5 py-4"><p className="text-xs font-semibold uppercase tracking-[.12em] text-neutral-500">Cozinha</p><h2 className="mt-1 text-lg font-semibold">Tempo médio de preparo por prato</h2><p className="mt-1 text-xs text-neutral-500">Tempo real medido entre “Iniciar preparo” e “Marcar prato pronto” em cada item. Itens antigos sem marcação aparecem como “Sem dados”.</p></div>
        {analytics.products.length ? <div className="divide-y divide-white/50">{analytics.products.slice().sort((a, b) => (b.prep?.samples ?? 0) - (a.prep?.samples ?? 0)).map((product) => <div key={product.key} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 px-5 py-3 text-sm"><span className="truncate font-medium">{product.name}</span><span className="text-right tabular-nums text-neutral-500">{product.units} un.</span><span className="min-w-20 text-right font-semibold tabular-nums">{product.prep ? <>{Math.round(product.prep.totalMinutes / product.prep.samples)} min <small className="block text-[10px] font-normal text-neutral-500">{product.prep.samples} medições</small></> : 'Sem dados'}</span></div>)}</div> : <p className="p-5 text-sm text-neutral-500">Os tempos aparecerão depois que a equipe marcar o início e a conclusão do preparo de cada prato.</p>}
      </Card>
    </section> : <section id="orders-panel" role="tabpanel" aria-labelledby="orders-tab" className="space-y-5">
      {menuSource === 'external' && <Card className="orders-glass-surface border-amber-200/70 bg-amber-50/70 p-4 text-sm text-amber-900">O cardápio externo é apenas um link. Para receber pedidos pelo QR de mesa do Mavoo, selecione “Usar o cardápio criado no Mavoo” em Informações.</Card>}
      <Card className="orders-glass-surface flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
        <div><h2 className="font-semibold">Pedidos pelo QR da mesa</h2><p className="mt-0.5 text-xs text-neutral-500">Links externos permitem apenas montar uma comanda de demonstração. O pedido real exige o QR de uma mesa.</p></div>
        <Toggle label="Aceitar pedidos por QR de mesa" checked={fulfillment.dine_in_enabled} disabled={!settingsLoaded} onChange={(v) => void saveFulfillment({ ...fulfillment, dine_in_enabled: v })} />
      </Card>
      <Card className="orders-glass-surface divide-y divide-white/50 overflow-hidden">
        <div className="flex items-center justify-between gap-3 p-4 sm:p-5">
          <div><h2 className="font-semibold">Fila de atendimento</h2><p className="mt-0.5 text-xs text-neutral-500">Atualiza automaticamente quando chegam pedidos.</p></div>
          <div className="flex rounded-xl bg-neutral-100 p-1 text-xs"><button onClick={() => setFilter('open')} className={`rounded-lg px-3 py-1.5 ${filter === 'open' ? 'bg-white shadow-sm' : 'text-neutral-500'}`}>Em aberto</button><button onClick={() => setFilter('all')} className={`rounded-lg px-3 py-1.5 ${filter === 'all' ? 'bg-white shadow-sm' : 'text-neutral-500'}`}>Todos</button></div>
        </div>
        {visible.length === 0 ? <Empty icon={<ClipboardList className="h-8 w-8" />} title="Nenhum pedido por aqui" desc={filter === 'open' ? 'Novos pedidos vão aparecer nesta fila.' : 'Ainda não há pedidos registrados.'} /> : visible.map((order) => (
          <button key={order.id} onClick={() => setSelected(order)} className="flex w-full flex-wrap items-center gap-3 p-4 text-left transition-colors hover:bg-white/35 sm:px-5">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${order.status === 'new' ? 'bg-orange-100 text-orange-700' : 'bg-neutral-100 text-neutral-600'}`}><ClipboardList className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 font-semibold">Pedido #{order.order_number}<Badge tone={STATUS[order.status].tone}>{STATUS[order.status].label}</Badge></span><span className="mt-1 block truncate text-xs text-neutral-500">{order.customer_name} · {FULFILLMENT[order.fulfillment]}{order.table_label ? ` · Mesa ${order.table_label}` : ''} · {order.origin === 'table' ? 'QR da mesa' : 'Cardápio online'}</span></span>
            <span className="text-right"><span className="block text-sm font-semibold tabular-nums">{formatMoney(order.total_cents)}</span><span className="text-xs text-neutral-500">{new Date(order.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></span>
          </button>
        ))}
      </Card>
    </section>}
    {selected && <OrderDetail order={selected} onClose={() => setSelected(null)} onStatus={(status) => changeStatus(selected, status)} onItemPreparation={changeItemPreparation} busy={busy} />}
  </div>;
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return <Card className="orders-glass-surface p-4"><p className="text-xs text-neutral-500">{label}</p><p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p></Card>;
}

function ProductRanking({ title, detail, products, mode }: { title: string; detail: string; products: { key: string; name: string; units: number }[]; mode: 'high' | 'low' }) {
  const max = Math.max(1, ...products.map((product) => product.units));
  return <Card className="orders-glass-surface p-5 sm:p-6">
    <p className="text-xs font-semibold uppercase tracking-[.12em] text-neutral-500">Cardápio</p><h2 className="mt-1 text-lg font-semibold">{title}</h2><p className="text-xs text-neutral-500">{detail}</p>
    {products.length ? <ol className="mt-5 space-y-4">{products.map((product, i) => <li key={product.key}>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-sm"><span className="flex min-w-0 items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white/55 text-[11px] font-semibold text-neutral-500">{i + 1}</span><span className="truncate">{product.name}</span></span><b className="tabular-nums">{product.units} un.</b></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-black/5"><div className={`h-full rounded-full ${mode === 'high' ? 'bg-orange-500' : 'bg-slate-400'}`} style={{ width: `${product.units / max * 100}%` }} /></div>
    </li>)}</ol> : <p className="mt-5 text-sm text-neutral-500">Ainda não há dados suficientes para comparar os pratos.</p>}
  </Card>;
}

function OrderDetail({ order, onClose, onStatus, onItemPreparation, busy }: { order: Order; onClose(): void; onStatus(status: OrderStatus): void; onItemPreparation(itemId: string, action: 'start' | 'ready'): void; busy: boolean }) {
  const next = NEXT[order.status];
  const canAdvance = next;
  return <Modal open onClose={onClose} title={`Pedido #${order.order_number}`} wide footer={<div className="flex w-full flex-wrap justify-between gap-2"><div>{['new','confirmed','preparing'].includes(order.status) && <Button variant="danger" disabled={busy} onClick={() => onStatus('cancelled')}><X className="h-4 w-4" />Cancelar</Button>}</div><div className="flex gap-2"><Button variant="secondary" onClick={onClose}>Fechar</Button>{canAdvance && <Button disabled={busy} onClick={() => onStatus(next.status)}>{next.status === 'confirmed' ? <Check className="h-4 w-4" /> : <Utensils className="h-4 w-4" />}{next.label}</Button>}</div></div>}>
    <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS[order.status].tone}>{STATUS[order.status].label}</Badge><Badge>{FULFILLMENT[order.fulfillment]}</Badge><span className="text-xs text-neutral-500">{new Date(order.created_at).toLocaleString('pt-BR')}</span></div>
    <div className="mt-4 grid gap-2 rounded-xl bg-neutral-50 p-3 text-sm sm:grid-cols-2"><p className="font-medium">{order.customer_name}</p><a href={`tel:${order.customer_phone}`} className="inline-flex items-center gap-1.5 text-neutral-600"><Phone className="h-3.5 w-3.5" />{order.customer_phone}</a><p className="inline-flex items-center gap-1.5 text-neutral-600"><MapPin className="h-3.5 w-3.5" />{order.fulfillment === 'delivery' ? order.delivery_address : order.table_label ? `Mesa ${order.table_label}` : FULFILLMENT[order.fulfillment]}</p><p className="text-neutral-600">Origem: {order.origin === 'table' ? 'QR da mesa' : 'Cardápio online'}</p></div>
    <div className="mt-5"><h3 className="mb-2 text-sm font-semibold">Itens do pedido</h3><ul className="divide-y divide-neutral-100">{(order.order_items ?? []).map((item) => <li key={item.id} className="flex flex-wrap items-start gap-3 py-3"><span className="grid h-7 min-w-7 place-items-center rounded-lg bg-neutral-100 px-1 text-xs font-semibold">{item.quantity}×</span><div className="min-w-0 flex-1"><p className="text-sm font-medium">{item.product_name}</p>{item.options.length > 0 && <p className="text-xs text-neutral-500">{item.options.map((option) => option.name).join(' · ')}</p>}{item.note && <p className="mt-1 text-xs text-orange-800">Obs.: {item.note}</p>}<div className="mt-2 flex flex-wrap items-center gap-2">{item.ready_at && item.preparation_started_at ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">Pronto · {formatDuration(Date.parse(item.ready_at) - Date.parse(item.preparation_started_at))}</span> : item.preparation_started_at ? <><span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">Em preparo</span><Button size="sm" variant="secondary" disabled={busy || order.status === 'completed' || order.status === 'cancelled'} onClick={() => onItemPreparation(item.id, 'ready')}>Marcar prato pronto</Button></> : <Button size="sm" variant="secondary" disabled={busy || order.status === 'new' || order.status === 'completed' || order.status === 'cancelled'} onClick={() => onItemPreparation(item.id, 'start')}>Iniciar preparo</Button>}</div></div><b className="ml-auto text-sm tabular-nums">{formatMoney(item.line_total_cents)}</b></li>)}</ul><div className="flex justify-between border-t border-neutral-200 pt-3 text-sm font-semibold"><span>Total</span><span>{formatMoney(order.total_cents)}</span></div></div>
  </Modal>;
}

function formatDuration(milliseconds: number) {
  const minutes = Math.max(1, Math.round(milliseconds / 60_000));
  return `${minutes} min`;
}
