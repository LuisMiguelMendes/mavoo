import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { FEATURES } from '../../lib/types';
import { Card, ErrorBox, Loading, PageHeader, Toggle, useAction } from '../../components/ui';
import { useManager } from '../admin/ctx';

export default function Features() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () =>
    must(await supabase.from('restaurant_features').select('feature_key, enabled').eq('restaurant_id', restaurant.id)) as { feature_key: string; enabled: boolean }[], [restaurant.id]);
  const { run } = useAction();
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  const on = (k: string) => data.find((f) => f.feature_key === k)?.enabled ?? false;

  const set = (k: string, enabled: boolean) => run(async () => {
    const { error: e } = await supabase.from('restaurant_features').upsert({ restaurant_id: restaurant.id, feature_key: k, enabled });
    if (e) throw e;
    reload();
  });

  return (
    <>
      <PageHeader title="Funcionalidades" desc="Ative ou desative recursos deste restaurante. O que estiver desativado some da página pública imediatamente." />
      <Card className="divide-y divide-neutral-100">
        {FEATURES.map((f) => (
          <div key={f.key} className="flex items-center justify-between gap-4 p-4">
            <div><p className="font-medium">{f.label}</p><p className="text-xs text-neutral-500">{f.desc}</p></div>
            <Toggle label={f.label} checked={on(f.key)} onChange={(v) => set(f.key, v)} />
          </div>
        ))}
      </Card>
    </>
  );
}
