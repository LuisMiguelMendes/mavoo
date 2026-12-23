import { Sheet } from '../../components/Sheet';
import type { useComanda } from './useComanda';
import { I, buzz } from './nfcKit';
import { useState } from 'react';
import { supabase } from '../../lib/supabase';

interface OrderOptions { loaded: boolean; pickup?: boolean; delivery?: boolean; dineIn: boolean; deliveryFeeCents?: number }

/**
 * Comanda informativa ou envio de pedido, conforme a funcionalidade habilitada no tenant.
 */
export function ComandaSheet({ open, onClose, comanda, money, tableLabel, restaurantName, restaurantId, orderEnabled = false, orderOptions = { loaded: true, dineIn: true }, tableToken = null }: {
  open: boolean; onClose(): void; comanda: ReturnType<typeof useComanda>; money(c: number): string; tableLabel: string | null; restaurantName: string;
  restaurantId: string; orderEnabled?: boolean; orderOptions?: OrderOptions; tableToken?: string | null;
}) {
  const { lines } = comanda;
  const [orderForm, setOrderForm] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [fulfillment] = useState<'dine_in'>('dine_in');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<number | null>(null);
  const fulfillmentChoices = tableToken && orderOptions.dineIn ? [{ value: 'dine_in' as const, label: `Na mesa${tableLabel ? ` ${tableLabel}` : ''}` }] : [];
  const total = comanda.subtotal;
  const clear = () => { if (window.confirm('Limpar toda a comanda?')) { comanda.clear(); onClose(); } };
  const sendOrder = async () => {
    if (sending || lines.length === 0) return;
    setSending(true); setError('');
    const { data, error: submitError } = await supabase.rpc('place_restaurant_order', {
      p_restaurant_id: restaurantId,
      p_items: lines.map((line) => ({ product_id: line.productId, variation_id: line.variation?.id ?? null, addon_ids: line.addons.map((a) => a.id), quantity: line.qty, note: line.note ?? null })),
      p_customer_name: customerName, p_customer_phone: customerPhone, p_fulfillment: fulfillment,
      p_delivery_address: null, p_table_token: tableToken,
    });
    setSending(false);
    if (submitError) { setError(submitError.message.includes('não está mais disponível') ? submitError.message : 'Não foi possível enviar. Confira seus dados e tente novamente.'); return; }
    const result = data as { order_number: number };
    setReceipt(result.order_number); comanda.clear(); setOrderForm(false);
  };

  return (
    <Sheet open={open} onClose={onClose} title={orderEnabled ? 'Seu pedido' : 'Sua comanda'}
      footer={lines.length > 0 && !receipt ? (
        <div>
          <div className="n-tot"><span>Total</span><strong>{money(total)}</strong></div>
          <div className="n-actions">
            <button type="button" className="n-btn ghost" onClick={clear}>Esvaziar</button>
            {orderEnabled ? <button type="button" className="n-btn" disabled={orderForm && (!orderOptions.loaded || sending || !fulfillmentChoices.length || customerName.trim().length < 2 || customerPhone.replace(/\D/g, '').length < 10)} onClick={() => orderForm ? void sendOrder() : setOrderForm(true)}>{sending ? 'Enviando…' : orderForm ? 'Enviar pedido' : 'Fazer pedido'}</button> : <button type="button" className="n-btn" onClick={onClose}>Continuar vendo</button>}
          </div>
        </div>
      ) : undefined}>
      {receipt ? <div className="n-hintcard"><span><b>Pedido #{receipt} enviado!</b> O restaurante recebeu seu pedido. Acompanhe a confirmação com a equipe.</span><button className="n-btn" onClick={() => { setReceipt(null); onClose(); }}>Concluir</button></div> : <>
      {!orderEnabled && <div className="n-hintcard">{I.info}<span><b>Comanda informativa.</b> Ajuda a organizar seu pedido, mas não é enviada ao restaurante.</span></div>}
      {lines.length === 0 ? (
        <p>Ainda vazia. Toque no + dos pratos para montar a sua seleção.</p>
      ) : (
        <>
          <p style={{ marginBottom: '.4rem' }}>{restaurantName}{tableLabel ? ` · ${tableLabel}` : ''}</p>
          <ul className="n-lines">
            {lines.map((l) => (
              <li key={l.key}>
                <div className="n-ln">
                  <b>{l.name}</b>
                  <small>{[l.variation?.name, ...l.addons.map((a) => `+ ${a.name}`)].filter(Boolean).join(' · ') || `${money(l.unitCents)} cada`}</small>
                  {l.note && <small className="n-note-line">“{l.note}”</small>}
                </div>
                <strong>{money(l.unitCents * l.qty)}</strong>
                <div className="n-qty sm">
                  <button type="button" aria-label={l.qty === 1 ? `Remover ${l.name}` : `Diminuir ${l.name}`} onClick={() => { comanda.setQty(l.key, l.qty - 1); buzz(6); }}>{l.qty === 1 ? I.trash : I.minus}</button>
                  <span aria-live="polite">{l.qty}</span>
                  <button type="button" aria-label={`Aumentar ${l.name}`} onClick={() => { comanda.setQty(l.key, l.qty + 1); buzz(6); }}>{I.plus}</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {orderForm && lines.length > 0 && <div className="n-order-form">
        <h3>Seus dados</h3>
        {!orderOptions.loaded && <p className="n-order-note">Carregando as opções do restaurante…</p>}
        <label>Nome<input autoComplete="name" maxLength={100} value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Como podemos chamar você?" /></label>
        <label>WhatsApp / telefone<input autoComplete="tel" inputMode="tel" maxLength={20} value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="(11) 99999-9999" /></label>
        {!fulfillmentChoices.length && <p className="n-order-note">Este QR de mesa não está aceitando pedidos agora.</p>}
        {error && <p role="alert" className="n-order-error">{error}</p>}
      </div>}
      </>}
    </Sheet>
  );
}
