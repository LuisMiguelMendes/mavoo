import { useState } from 'react';
import { Check, MessageSquare, Star, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { fmtDate } from '../../lib/utils';
import { Badge, Card, Empty, ErrorBox, IconButton, Loading, PageHeader, Select, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';

interface F { id: string; rating: number; comment: string | null; contact: string | null; is_read: boolean; created_at: string; tables: { label: string } | { label: string }[] | null }

export default function Feedbacks() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.from('feedbacks').select('id, rating, comment, contact, is_read, created_at, tables(label)')
      .eq('restaurant_id', restaurant.id).order('created_at', { ascending: false }).limit(300)) as unknown as F[], [restaurant.id]);
  const [filter, setFilter] = useState('all');
  const { run } = useAction();

  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  const rows = data.filter((f) => (filter === 'all' ? true : filter === 'unread' ? !f.is_read : f.rating === Number(filter)));
  const avg = data.length ? (data.reduce((s, f) => s + f.rating, 0) / data.length).toFixed(1) : '—';

  const mark = (f: F) => run(async () => { const { error: e } = await supabase.from('feedbacks').update({ is_read: !f.is_read }).eq('id', f.id); if (e) throw e; reload(); });
  const del = async (f: F) => {
    if (!window.confirm('Excluir este feedback?')) return;
    await run(async () => { const { error: e } = await supabase.from('feedbacks').delete().eq('id', f.id); if (e) throw e; reload(); }, 'Feedback excluído');
  };

  return (
    <>
      <PageHeader title="Feedbacks" desc="Avaliações privadas enviadas pelos clientes (não aparecem publicamente)."
        actions={<Select className="w-44" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrar">
          <option value="all">Todos</option><option value="unread">Não lidos</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} estrela{n > 1 ? 's' : ''}</option>)}
        </Select>} />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Card className="p-4"><p className="text-xs text-neutral-500">Total</p><p className="text-2xl font-semibold">{data.length}</p></Card>
        <Card className="p-4"><p className="text-xs text-neutral-500">Nota média</p><p className="text-2xl font-semibold">{avg}</p></Card>
        <Card className="p-4"><p className="text-xs text-neutral-500">Não lidos</p><p className="text-2xl font-semibold">{data.filter((f) => !f.is_read).length}</p></Card>
      </div>
      {rows.length === 0 ? <Empty icon={<MessageSquare className="h-8 w-8" />} title="Nenhum feedback" desc="Os comentários enviados pela página pública aparecem aqui." /> : (
        <div className="space-y-3">
          {rows.map((f) => {
            const t = Array.isArray(f.tables) ? f.tables[0] : f.tables;
            return (
              <Card key={f.id} className={`p-4 ${f.is_read ? '' : 'border-neutral-900/30'}`}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex" aria-label={`${f.rating} de 5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`h-4 w-4 ${n <= f.rating ? 'fill-amber-400 text-amber-500' : 'text-neutral-300'}`} />)}</span>
                      {!f.is_read && <Badge tone="blue">Novo</Badge>}
                      {t && <Badge>{t.label}</Badge>}
                      <span className="text-xs text-neutral-400">{fmtDate(f.created_at)}</span>
                    </div>
                    {f.comment ? <p className="mt-2 whitespace-pre-wrap break-words text-sm">{f.comment}</p> : <p className="mt-2 text-sm text-neutral-400">Sem comentário.</p>}
                    {f.contact && <p className="mt-1 text-xs text-neutral-500">Contato: {f.contact}</p>}
                  </div>
                  <IconButton label={f.is_read ? 'Marcar como não lido' : 'Marcar como lido'} onClick={() => mark(f)}><Check className={`h-4 w-4 ${f.is_read ? 'text-emerald-600' : ''}`} /></IconButton>
                  <IconButton label="Excluir" onClick={() => del(f)}><Trash2 className="h-4 w-4 text-red-600" /></IconButton>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
