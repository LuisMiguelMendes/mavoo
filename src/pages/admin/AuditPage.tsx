import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { fmtDate } from '../../lib/utils';
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader } from '../../components/ui';

interface Log { id: number; restaurant_id: string | null; actor_email: string | null; action: string; table_name: string; record_id: string | null; changes: unknown; created_at: string }

export function AuditList({ restaurantId }: { restaurantId: string | null }) {
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.rpc('list_audit_logs', { p_restaurant_id: restaurantId, p_limit: 200 })) as Log[], [restaurantId]);
  const [open, setOpen] = useState<number | null>(null);
  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data?.length) return <Empty title="Nenhuma ação registrada" />;
  const tone = (a: string) => (a === 'INSERT' ? 'green' : a === 'DELETE' ? 'red' : 'blue');
  return (
    <Card className="divide-y divide-neutral-100">
      {data.map((l) => (
        <div key={l.id} className="p-3">
          <button className="flex w-full items-center gap-3 text-left text-sm" onClick={() => setOpen(open === l.id ? null : l.id)} aria-expanded={open === l.id}>
            {open === l.id ? <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400" />}
            <Badge tone={tone(l.action)}>{l.action}</Badge>
            <span className="font-medium">{l.table_name}</span>
            <span className="min-w-0 flex-1 truncate text-neutral-500">{l.actor_email ?? 'sistema'}</span>
            <span className="shrink-0 text-xs text-neutral-400">{fmtDate(l.created_at)}</span>
          </button>
          {open === l.id && <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-neutral-50 p-3 text-xs">{JSON.stringify(l.changes, null, 2)}</pre>}
        </div>
      ))}
    </Card>
  );
}

export default function AuditPage() {
  return (
    <>
      <PageHeader title="Auditoria" desc="Registro das últimas ações administrativas (200 mais recentes). Senhas de Wi-Fi nunca são gravadas." />
      <AuditList restaurantId={null} />
    </>
  );
}
