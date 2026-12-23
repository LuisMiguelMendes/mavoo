import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ImageIcon, LayoutList, Pencil, Plus, Search, Star, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, saveOrder, useData } from '../../lib/data';
import { centsToInput, formatMoney, moveId, parseMoney } from '../../lib/utils';
import { Badge, Button, Card, Empty, ErrorBox, Field, IconButton, Input, Loading, Modal, PageHeader, Select, Textarea, Toggle, useAction } from '../../components/ui';
import { ImageUpload } from '../../components/ImageUpload';
import { useManager } from '../admin/ctx';

export interface Prod {
  id: string; category_id: string | null; name: string; description: string | null; price_cents: number; promo_price_cents: number | null;
  ingredients: string[]; is_available: boolean; is_featured: boolean; position: number;
  product_images: { id: string; url: string; position: number }[];
  product_tags: { id: string; label: string }[];
  product_options: { id: string; kind: 'addon' | 'variation'; name: string; price_cents: number; is_available: boolean; position: number }[];
}
interface Cat { id: string; name: string }

export const PRODUCT_SELECT = 'id, category_id, name, description, price_cents, promo_price_cents, ingredients, is_available, is_featured, position, product_images(id, url, position), product_tags(id, label), product_options(id, kind, name, price_cents, is_available, position)';

export function useMenu(restaurantId: string) {
  return useData(async () => {
    const [c, p] = await Promise.all([
      supabase.from('categories').select('id, name').eq('restaurant_id', restaurantId).order('position').order('created_at'),
      supabase.from('products').select(PRODUCT_SELECT).eq('restaurant_id', restaurantId).order('position').order('created_at'),
    ]);
    return { categories: must(c) as Cat[], products: must(p) as unknown as Prod[] };
  }, [restaurantId]);
}

export default function Products() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useMenu(restaurant.id);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [editing, setEditing] = useState<Prod | 'new' | null>(null);
  const { run } = useAction();

  const list = useMemo(() => (data?.products ?? []).filter((p) =>
    (cat === 'all' || (cat === 'none' ? !p.category_id : p.category_id === cat)) && p.name.toLowerCase().includes(q.toLowerCase())), [data, q, cat]);
  const catName = (id: string | null) => data?.categories.find((c) => c.id === id)?.name ?? 'Sem categoria';

  // reordena dentro da lista visível, mantendo os demais produtos onde estão
  const move = (id: string, dir: -1 | 1) => run(async () => {
    const all = (data?.products ?? []).map((p) => p.id);
    const visible = list.map((p) => p.id);
    const moved = moveId(visible, id, dir);
    const slots = all.map((x, i) => (visible.includes(x) ? i : -1)).filter((i) => i >= 0);
    const next = [...all];
    slots.forEach((slot, k) => { next[slot] = moved[k]; });
    await saveOrder('products', next);
    reload();
  });
  const toggle = (p: Prod, field: 'is_available' | 'is_featured') => run(async () => {
    const { error: e } = await supabase.from('products').update({ [field]: !p[field] }).eq('id', p.id); if (e) throw e; reload();
  });
  const remove = async (p: Prod) => {
    if (!window.confirm(`Excluir "${p.name}"?`)) return;
    await run(async () => { const { error: e } = await supabase.from('products').delete().eq('id', p.id); if (e) throw e; reload(); }, 'Produto excluído');
  };

  return (
    <>
      <PageHeader title="Produtos" desc="Itens do cardápio com foto, preço, adicionais e variações."
        actions={<Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Novo produto</Button>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[180px] flex-1"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-neutral-400" /><Input className="pl-9" placeholder="Buscar produto" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar produto" /></div>
        <Select className="w-48" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filtrar por categoria">
          <option value="all">Todas as categorias</option>
          {data?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="none">Sem categoria</option>
        </Select>
      </div>
      {loading ? <Loading /> : error || !data ? <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} /> : list.length === 0 ? (
        <Empty icon={<LayoutList className="h-8 w-8" />} title={data.products.length ? 'Nada encontrado' : 'Nenhum produto'} desc={data.products.length ? 'Ajuste a busca ou o filtro.' : 'Cadastre o primeiro produto do cardápio.'}
          action={!data.products.length ? <Button onClick={() => setEditing('new')}><Plus className="h-4 w-4" />Novo produto</Button> : undefined} />
      ) : (
        <Card className="divide-y divide-neutral-100">
          {list.map((p, i) => {
            const img = [...p.product_images].sort((a, b) => a.position - b.position)[0]?.url;
            return (
              <div key={p.id} className="flex items-center gap-3 p-3">
                <div className="hidden flex-col sm:flex">
                  <IconButton label="Subir" disabled={i === 0} onClick={() => move(p.id, -1)}><ArrowUp className="h-4 w-4" /></IconButton>
                  <IconButton label="Descer" disabled={i === list.length - 1} onClick={() => move(p.id, 1)}><ArrowDown className="h-4 w-4" /></IconButton>
                </div>
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-neutral-100">
                  {img ? <img src={img} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="h-5 w-5 text-neutral-300" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate font-medium">{p.name}</p>
                    {p.is_featured && <Badge tone="amber">Destaque</Badge>}
                    {p.promo_price_cents !== null && <Badge tone="green">Promoção</Badge>}
                    {!p.is_available && <Badge tone="red">Indisponível</Badge>}
                  </div>
                  <p className="truncate text-xs text-neutral-500">{catName(p.category_id)} · {p.promo_price_cents !== null ? <><s>{formatMoney(p.price_cents)}</s> {formatMoney(p.promo_price_cents)}</> : formatMoney(p.price_cents)}</p>
                </div>
                <IconButton label={p.is_featured ? 'Remover destaque' : 'Destacar'} onClick={() => toggle(p, 'is_featured')}><Star className={p.is_featured ? 'h-4 w-4 fill-amber-400 text-amber-500' : 'h-4 w-4'} /></IconButton>
                <Toggle label={`${p.name} disponível`} checked={p.is_available} onChange={() => toggle(p, 'is_available')} />
                <IconButton label="Editar" onClick={() => setEditing(p)}><Pencil className="h-4 w-4" /></IconButton>
                <IconButton label="Excluir" onClick={() => remove(p)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
              </div>
            );
          })}
        </Card>
      )}
      {editing && data && <ProductModal product={editing === 'new' ? null : editing} categories={data.categories} nextPosition={data.products.length} restaurantId={restaurant.id}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

interface OptDraft { uid: number; kind: 'addon' | 'variation'; name: string; price: string }
let optUid = 0;

function ProductModal({ product, categories, nextPosition, restaurantId, onClose, onSaved }: {
  product: Prod | null; categories: Cat[]; nextPosition: number; restaurantId: string; onClose(): void; onSaved(): void;
}) {
  const [name, setName] = useState(product?.name ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [categoryId, setCategoryId] = useState(product?.category_id ?? '');
  const [price, setPrice] = useState(centsToInput(product?.price_cents));
  const [promo, setPromo] = useState(centsToInput(product?.promo_price_cents));
  const [ingredients, setIngredients] = useState((product?.ingredients ?? []).join(', '));
  const [tags, setTags] = useState((product?.product_tags ?? []).map((t) => t.label).join(', '));
  const [available, setAvailable] = useState(product?.is_available ?? true);
  const [featured, setFeatured] = useState(product?.is_featured ?? false);
  const [images, setImages] = useState<string[]>([...(product?.product_images ?? [])].sort((a, b) => a.position - b.position).map((i) => i.url));
  const [opts, setOpts] = useState<OptDraft[]>([...(product?.product_options ?? [])].sort((a, b) => a.position - b.position).map((o) => ({ uid: ++optUid, kind: o.kind, name: o.name, price: o.kind === 'variation' && o.price_cents === 0 ? '' : centsToInput(o.price_cents) })));
  const { run, busy } = useAction();

  const save = async () => {
    const ok = await run(async () => {
      const priceCents = parseMoney(price);
      if (priceCents === null) throw new Error('Informe um preço válido.');
      const promoCents = promo.trim() ? parseMoney(promo) : null;
      if (promo.trim() && (promoCents === null || promoCents >= priceCents)) throw new Error('O preço promocional deve ser menor que o preço normal.');
      const ordered = [...opts.filter((o) => o.kind === 'variation'), ...opts.filter((o) => o.kind === 'addon')].filter((o) => o.name.trim());
      const optRows = ordered.map((o, i) => {
        const c = o.price.trim() ? parseMoney(o.price) : 0;
        if (c === null) throw new Error(`Preço inválido em "${o.name}".`);
        return { kind: o.kind, name: o.name.trim(), price_cents: c, position: i };
      });
      const tagList = [...new Set(tags.split(',').map((t) => t.trim()).filter(Boolean))].slice(0, 6);
      if (tagList.some((t) => t.length > 24)) throw new Error('Cada etiqueta pode ter no máximo 24 caracteres.');

      const row = {
        name: name.trim(), description: description.trim() || null, category_id: categoryId || null, price_cents: priceCents,
        promo_price_cents: promoCents, ingredients: ingredients.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 40),
        is_available: available, is_featured: featured,
      };
      let id = product?.id;
      if (id) { const r = await supabase.from('products').update(row).eq('id', id); if (r.error) throw r.error; }
      else {
        const r = await supabase.from('products').insert({ ...row, restaurant_id: restaurantId, position: nextPosition }).select('id').single();
        if (r.error) throw r.error;
        id = r.data.id as string;
      }

      // insere os novos ANTES de apagar os antigos: se algo falhar, nada se perde
      const sync = async (table: string, oldIds: string[], rows: Record<string, unknown>[]) => {
        if (rows.length) { const r = await supabase.from(table).insert(rows.map((x) => ({ ...x, restaurant_id: restaurantId, product_id: id }))); if (r.error) throw r.error; }
        if (oldIds.length) { const r = await supabase.from(table).delete().in('id', oldIds); if (r.error) throw r.error; }
      };
      await sync('product_images', (product?.product_images ?? []).map((x) => x.id), images.map((url, i) => ({ url, position: i })));
      await sync('product_tags', (product?.product_tags ?? []).map((x) => x.id), tagList.map((label) => ({ label })));
      await sync('product_options', (product?.product_options ?? []).map((x) => x.id), optRows);
      return true;
    }, 'Produto salvo');
    if (ok) onSaved();
  };

  const setOpt = (uid: number, patch: Partial<OptDraft>) => setOpts((a) => a.map((o) => (o.uid === uid ? { ...o, ...patch } : o)));
  const addOpt = (kind: OptDraft['kind']) => setOpts((a) => [...a, { uid: ++optUid, kind, name: '', price: '' }]);
  const optRowsFor = (kind: OptDraft['kind']) => opts.filter((o) => o.kind === kind).map((o) => (
    <div key={o.uid} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
      <Input className="col-span-2 sm:col-span-1" value={o.name} maxLength={80} placeholder={kind === 'variation' ? 'Ex.: Limão, Ao ponto, 500ml' : 'Ex.: Bacon'} onChange={(e) => setOpt(o.uid, { name: e.target.value })} aria-label="Nome da opção" />
      <Input inputMode="decimal" placeholder={kind === 'variation' ? 'Sem preço' : '0,00 (grátis)'} value={o.price} onChange={(e) => setOpt(o.uid, { price: e.target.value })} aria-label="Preço da opção" />
      <IconButton label="Remover" onClick={() => setOpts((a) => a.filter((x) => x.uid !== o.uid))}><Trash2 className="h-4 w-4" /></IconButton>
    </div>
  ));

  return (
    <Modal open wide onClose={onClose} title={product ? 'Editar produto' : 'Novo produto'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={busy} disabled={!name.trim() || !price.trim()} onClick={save}>Salvar</Button></>}>
      <Field label="Nome"><Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      <Field label="Descrição"><Textarea value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} className="min-h-[72px]" /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Categoria"><Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}><option value="">Sem categoria</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Preço (R$)"><Input inputMode="decimal" placeholder="0,00" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Preço promocional" hint="Opcional"><Input inputMode="decimal" placeholder="—" value={promo} onChange={(e) => setPromo(e.target.value)} /></Field>
      </div>
      <Field label="Ingredientes" hint="Separe por vírgula."><Input value={ingredients} onChange={(e) => setIngredients(e.target.value)} placeholder="pão brioche, blend 160g, queijo prato" /></Field>
      <Field label="Etiquetas" hint="Até 6, separadas por vírgula. Ex.: Novo, Vegano, Happy hour"><Input value={tags} onChange={(e) => setTags(e.target.value)} /></Field>

      <div>
        <span className="mb-1 block text-xs font-medium tracking-wide text-neutral-600">Fotos</span>
        <div className="flex flex-wrap gap-3">
          {images.map((url, i) => (
            <div key={url} className="relative h-20 w-20 overflow-hidden rounded-lg border border-neutral-200">
              <img src={url} alt="" className="h-full w-full object-cover" />
              {i === 0 && <span className="absolute bottom-0 left-0 right-0 bg-black/60 text-center text-[10px] text-white">principal</span>}
              <button type="button" aria-label="Remover foto" onClick={() => setImages((a) => a.filter((u) => u !== url))} className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"><X className="h-3 w-3" /></button>
            </div>
          ))}
          {images.length < 5 && (
            <div className="w-full sm:w-auto"><ImageUpload restaurantId={restaurantId} kind="product" label="" shape="square" value={null} onChange={(u) => u && setImages((a) => [...a, u])} /></div>
          )}
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-neutral-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="block text-sm font-medium text-neutral-800">Variações</span>
            <span className="block text-xs text-neutral-500">O cliente escolhe 1. Com preço, ele substitui o do produto (300ml R$ 12, 500ml R$ 18). Deixe o preço vazio para sabores ou pontos (limão, laranja, ao ponto), que não mostram valor.</span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => addOpt('variation')}><Plus className="h-3.5 w-3.5" />Variação</Button>
        </div>
        {optRowsFor('variation')}
      </div>

      <div className="space-y-2 rounded-xl border border-neutral-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="block text-sm font-medium text-neutral-800">Adicionais</span>
            <span className="block text-xs text-neutral-500">Opcionais, o cliente marca quantos quiser e o valor soma ao preço (ex.: Bacon + R$ 4).</span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => addOpt('addon')}><Plus className="h-3.5 w-3.5" />Adicional</Button>
        </div>
        {optRowsFor('addon')}
      </div>

      <div className="flex flex-wrap gap-6 pt-1">
        <label className="flex items-center gap-2 text-sm"><Toggle label="Disponível" checked={available} onChange={setAvailable} />Disponível</label>
        <label className="flex items-center gap-2 text-sm"><Toggle label="Destaque" checked={featured} onChange={setFeatured} />Destaque</label>
      </div>
    </Modal>
  );
}
