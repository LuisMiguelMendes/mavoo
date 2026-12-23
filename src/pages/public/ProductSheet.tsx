import { useEffect, useMemo, useState } from 'react';
import { Sheet } from '../../components/Sheet';
import { buildLine, MAX_NOTE, MAX_QTY, unitPrice, variationHasPrice } from '../../lib/comanda';
import { safeUrl } from '../../lib/utils';
import type { ComandaLine, PublicProduct } from '../../lib/types';
import { I, Photo, buzz } from './nfcKit';

export function ProductSheet({ product, money, canAdd, onClose, onAdd }: {
  product: PublicProduct | null; money(c: number): string; canAdd: boolean; onClose(): void; onAdd(l: ComandaLine): void;
}) {
  // mantém o último produto durante a animação de saída
  const [shown, setShown] = useState<PublicProduct | null>(product);
  useEffect(() => { if (product) setShown(product); }, [product]);
  const p = product ?? shown;

  const [variationId, setVariationId] = useState<string | null>(null);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');

  const variations = useMemo(() => p?.options.filter((o) => o.kind === 'variation') ?? [], [p]);
  const addons = useMemo(() => p?.options.filter((o) => o.kind === 'addon') ?? [], [p]);

  useEffect(() => {
    if (product) { setVariationId(null); setAddonIds([]); setQty(1); setNote(''); }
  }, [product?.id]);

  if (!p) return null;
  // a primeira variação vale desde o primeiro quadro (sem piscar o preço/botão errado)
  const variation = variations.find((v) => v.id === variationId) ?? variations[0] ?? null;
  const interactive = canAdd && p.is_available;
  const chosen = addons.filter((a) => addonIds.includes(a.id));
  const unit = unitPrice(p, variation, chosen);
  const img = safeUrl(p.images[0]);

  return (
    <Sheet open={!!product} onClose={onClose} title={p.name}
      footer={interactive ? (
        <div className="n-buy">
          <div className="n-qty" role="group" aria-label="Quantidade">
            <button type="button" aria-label="Diminuir" onClick={() => { setQty((q) => Math.max(1, q - 1)); buzz(6); }}>{I.minus}</button>
            <span aria-live="polite">{qty}</span>
            <button type="button" aria-label="Aumentar" onClick={() => { setQty((q) => Math.min(MAX_QTY, q + 1)); buzz(6); }}>{I.plus}</button>
          </div>
          <button type="button" className="n-btn" onClick={() => onAdd(buildLine(p, variation, chosen, qty, note))}>
            <span>Adicionar à comanda</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{money(unit * qty)}</span>
          </button>
        </div>
      ) : undefined}>
      {img && <div className="n-dph"><Photo src={img} name={p.name} /></div>}
      {!p.is_available && <p className="n-warn">Indisponível no momento</p>}
      {p.tags.length > 0 && <div className="n-dtags">{p.tags.map((t) => <span key={t} className="n-tg">{t}</span>)}</div>}
      {p.description && <p>{p.description}</p>}
      {p.ingredients.length > 0 && <p className="n-ing"><b>Ingredientes:</b> {p.ingredients.join(' · ')}</p>}

      {variations.length > 0 && (
        <div className="n-og" role={interactive ? 'radiogroup' : 'group'} aria-label="Variações">
          <h4>{interactive ? 'Escolha uma opção' : 'Opções'}{interactive && <small>Obrigatório · escolha 1</small>}</h4>
          {variations.map((v) => {
            const inner = <><span className="n-mk round" aria-hidden /><span className="n-on">{v.name}</span>{variationHasPrice(v) && <b>{money(v.price_cents)}</b>}</>;
            return interactive
              ? <button key={v.id} type="button" role="radio" aria-checked={variation?.id === v.id} className="n-opt" onClick={() => { setVariationId(v.id); buzz(6); }}>{inner}</button>
              : <div key={v.id} className="n-opt ro"><span className="n-on">{v.name}</span>{variationHasPrice(v) && <b>{money(v.price_cents)}</b>}</div>;
          })}
        </div>
      )}
      {addons.length > 0 && (
        <div className="n-og" role="group" aria-label="Adicionais">
          <h4>Adicionais<small>{interactive ? 'Opcional · escolha quantos quiser' : 'Opcional'}</small></h4>
          {addons.map((a) => {
            const price = a.price_cents > 0 ? `+ ${money(a.price_cents)}` : 'grátis';
            return interactive
              ? (
                <button key={a.id} type="button" role="checkbox" aria-checked={addonIds.includes(a.id)} className="n-opt"
                  onClick={() => { setAddonIds((s) => (s.includes(a.id) ? s.filter((x) => x !== a.id) : [...s, a.id])); buzz(6); }}>
                  <span className="n-mk" aria-hidden /><span className="n-on">{a.name}</span><b>{price}</b>
                </button>
              )
              : <div key={a.id} className="n-opt ro"><span className="n-on">{a.name}</span><b>{price}</b></div>;
          })}
        </div>
      )}
      {interactive && (
        <label className="n-og n-note-f">
          <h4>Observação<small>Opcional</small></h4>
          <textarea className="n-input" rows={2} maxLength={MAX_NOTE} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: sem maionese, bem passado, sem cebola" />
        </label>
      )}
    </Sheet>
  );
}
