import { useState } from 'react';
import { ExternalLink, Eye, Plus, Save, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Toggle, useAction } from '../../components/ui';
import { TEMPLATE_KEYS, type TemplateKey } from '../public/templateRegistry';

type Template = { key: string; name: string; description: string; enabled: boolean };
type Restaurant = { id: string; slug: string; name: string; restaurant_themes: { template_key: string }[] | { template_key: string } | null };

export default function TemplatesAdmin() {
  const { data, loading, error, reload } = useData(async () => {
    const [templates, restaurants] = await Promise.all([
      supabase.from('menu_templates').select('key,name,description,enabled').order('name'),
      supabase.from('restaurants').select('id,slug,name,restaurant_themes(template_key)').order('name'),
    ]);
    return {
      templates: must(templates) as Template[],
      restaurants: must(restaurants) as unknown as Restaurant[],
    };
  }, []);
  const { run } = useAction();
  const [draft, setDraft] = useState<Record<string, Pick<Template, 'name' | 'description'>>>({});
  const [newKey, setNewKey] = useState<TemplateKey | ''>('');
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Não foi possível carregar os layouts.'} onRetry={reload} />;

  const saveTemplate = (t: Template) => run(async () => {
    const values = draft[t.key] ?? t;
    const { error: e } = await supabase.from('menu_templates').update({ name: values.name.trim(), description: values.description.trim() }).eq('key', t.key);
    if (e) throw e;
    reload();
  }, 'Layout atualizado');
  const setAvailability = (t: Template, enabled: boolean) => run(async () => {
    const { error: e } = await supabase.from('menu_templates').update({ enabled }).eq('key', t.key);
    if (e) throw e;
    reload();
  }, enabled ? 'Layout disponibilizado' : 'Layout desativado; restaurantes associados usam o fallback até nova atribuição');
  const assign = (restaurantId: string, key: string) => run(async () => {
    const { error: e } = await supabase.from('restaurant_themes').update({ template_key: key }).eq('restaurant_id', restaurantId);
    if (e) throw e;
    reload();
  }, 'Layout atribuído ao restaurante');
  const register = () => run(async () => {
    if (!newKey || !newName.trim()) throw new Error('Escolha um módulo e informe o nome do layout.');
    const { error: e } = await supabase.from('menu_templates').insert({ key: newKey, name: newName.trim(), description: newDescription.trim(), enabled: false });
    if (e) throw e;
    setNewKey(''); setNewName(''); setNewDescription(''); reload();
  }, 'Layout registrado como desativado');
  const remove = (t: Template) => {
    if (!window.confirm(`Remover o layout "${t.name}" do catálogo? Esta ação só é permitida quando nenhum restaurante está associado.`)) return;
    void run(async () => {
      const { error: e } = await supabase.from('menu_templates').delete().eq('key', t.key);
      if (e) throw e;
      reload();
    }, 'Layout removido do catálogo');
  };
  const currentKey = (r: Restaurant) => Array.isArray(r.restaurant_themes)
    ? r.restaurant_themes[0]?.template_key ?? 'classic'
    : r.restaurant_themes?.template_key ?? 'classic';

  return <>
    <PageHeader title="Layouts do cardápio" desc="Gerencie a disponibilidade dos layouts da plataforma e escolha o layout de cada restaurante." />
    {TEMPLATE_KEYS.some((key) => !data.templates.some((t) => t.key === key)) && <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2">
      <Field label="Módulo de layout">
        <Select value={newKey} onChange={(e) => setNewKey(e.target.value as TemplateKey | '')}>
          <option value="">Selecione um módulo incluído na aplicação</option>
          {TEMPLATE_KEYS.filter((key) => !data.templates.some((t) => t.key === key)).map((key) => <option key={key} value={key}>{key}</option>)}
        </Select>
      </Field>
      <Field label="Nome"><Input value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} /></Field>
      <Field label="Descrição"><Input value={newDescription} maxLength={300} onChange={(e) => setNewDescription(e.target.value)} /></Field>
      <div className="flex items-end"><Button disabled={!newKey || !newName.trim()} onClick={register}><Plus className="h-4 w-4" />Registrar desativado</Button></div>
    </Card>}
    <div className="space-y-4">
      {data.templates.map((t) => {
        const assignedCount = data.restaurants.filter((r) => currentKey(r) === t.key).length;
        const values = draft[t.key] ?? { name: t.name, description: t.description };
        return <Card key={t.key} className="overflow-hidden">
          <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_15rem] md:p-5">
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Badge tone={t.enabled ? 'green' : 'gray'}>{t.enabled ? 'Disponível' : 'Desativado'}</Badge>
                <span className="font-mono text-xs text-neutral-500">{t.key}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nome do layout">
                  <Input value={values.name} maxLength={80} onChange={(e) => setDraft({ ...draft, [t.key]: { ...values, name: e.target.value } })} />
                </Field>
                <Field label="Descrição">
                  <Input value={values.description} maxLength={300} onChange={(e) => setDraft({ ...draft, [t.key]: { ...values, description: e.target.value } })} />
                </Field>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm text-neutral-700"><Toggle checked={t.enabled} onChange={(v) => setAvailability(t, v)} label={`${t.enabled ? 'Desativar' : 'Disponibilizar'} ${t.name}`} /> Disponibilizar para novos restaurantes</label>
                <span className="text-xs text-neutral-500">Associado a {assignedCount} restaurante(s)</span>
                <Button size="sm" variant="secondary" onClick={() => saveTemplate(t)}><Save className="h-3.5 w-3.5" />Salvar detalhes</Button>
                {t.key !== 'classic' && <Button size="sm" variant="danger" disabled={assignedCount > 0} title={assignedCount > 0 ? 'Desassocie os restaurantes antes de remover.' : undefined} onClick={() => remove(t)}><Trash2 className="h-3.5 w-3.5" />Remover</Button>}
              </div>
            </div>
            <LayoutPreview templateKey={t.key} name={values.name} />
          </div>
          <div className="flex items-center gap-2 border-t border-neutral-100 bg-neutral-50 px-4 py-3 text-xs text-neutral-500 md:px-5">
            <Eye className="h-4 w-4" /> Prévia esquemática do layout
          </div>
        </Card>;
      })}
    </div>

    <section className="mt-8">
      <PageHeader title="Layout por restaurante" desc="Somente Super Admin pode alterar esta associação. Clientes só editam as opções visuais liberadas pelo layout atribuído." />
      <Card className="divide-y divide-neutral-100">
        {data.restaurants.map((r) => {
          const selected = currentKey(r);
          const selectedInfo = data.templates.find((t) => t.key === selected);
          return <div key={r.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{r.name}</p>
              <p className="truncate text-xs text-neutral-500">/r/{r.slug} · {selectedInfo?.name ?? 'Clássico (fallback)'}</p>
            </div>
            <Select className="w-full sm:w-56" aria-label={`Layout de ${r.name}`} value={selected} onChange={(e) => assign(r.id, e.target.value)}>
              {data.templates.filter((t) => t.enabled || t.key === selected).map((t) => <option key={t.key} value={t.key}>{t.name}{t.enabled ? '' : ' (desativado)'}</option>)}
            </Select>
            <a href={`/r/${r.slug}`} target="_blank" rel="noreferrer" className="press inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-neutral-600 hover:bg-neutral-100"><ExternalLink className="h-3.5 w-3.5" />Abrir cardápio</a>
          </div>;
        })}
      </Card>
    </section>
  </>;
}

function LayoutPreview({ templateKey, name }: { templateKey: string; name: string }) {
  const color: Record<string, string> = { classic: '#111827', bar: '#92400e', pizzeria: '#b91c1c', burger: '#292524', premium: '#57534e' };
  return <div className={`admin-layout-preview menu-layout menu-layout-${templateKey} overflow-hidden rounded-xl border border-neutral-200`} aria-label={`Prévia esquemática: ${name}`}>
    <div className="h-12" style={{ background: color[templateKey] ?? color.classic }} />
    <div className="space-y-2 bg-white p-3">
      <div className="h-2 w-2/5 rounded bg-neutral-300" />
      <div className="h-2 w-4/5 rounded bg-neutral-100" />
      <div className="grid grid-cols-2 gap-1.5"><div className="h-10 rounded border border-neutral-200" /><div className="h-10 rounded border border-neutral-200" /></div>
      <div className="h-2 w-3/5 rounded bg-neutral-100" />
    </div>
  </div>;
}
