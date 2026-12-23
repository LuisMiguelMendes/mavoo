import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { must, useData } from '../../lib/data';
import { DEFAULT_THEME, type ThemeRow } from '../../lib/types';
import { isHex } from '../../lib/utils';
import { Button, Card, ErrorBox, Field, Loading, PageHeader, Select, useAction } from '../../components/ui';
import { ImageUpload } from '../../components/ImageUpload';
import { NfcScope } from '../public/nfcKit';
import { useManager } from '../admin/ctx';
import { DEFAULT_CARD_STYLE, TEMPLATE_CUSTOMIZATIONS, resolveTemplateKey, templateStyleClass } from '../public/templateRegistry';
import { GOOGLE_FONTS } from '../../lib/google-fonts';

const COLORS: { key: keyof ThemeRow; label: string }[] = [
  { key: 'primary_color', label: 'Cor principal (botões)' },
  { key: 'accent_color', label: 'Cor de destaque (preços, selos)' },
  { key: 'background_color', label: 'Fundo' },
  { key: 'text_color', label: 'Texto' },
];

export default function Identity() {
  const { restaurant, reload } = useManager();
  const { data, loading, error, reload: reloadTheme } = useData(async () => {
    const { data: t, error: e } = await supabase.from('restaurant_themes').select('*').eq('restaurant_id', restaurant.id).maybeSingle();
    if (e) throw e;
    return (t as ThemeRow | null) ?? DEFAULT_THEME;
  }, [restaurant.id]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reloadTheme} />;
  return <Form key={restaurant.id} initial={data} onSaved={() => { reload(); reloadTheme(); }} />;
}

function Form({ initial, onSaved }: { initial: ThemeRow; onSaved(): void }) {
  const { restaurant } = useManager();
  const [theme, setTheme] = useState<ThemeRow>(initial);
  const [logo, setLogo] = useState<string | null>(restaurant.logo_url);
  const [cover, setCover] = useState<string | null>(restaurant.cover_url);
  const [favicon, setFavicon] = useState<string | null>(restaurant.favicon_url ?? null);
  const { run, busy } = useAction();
  const valid = COLORS.every((c) => isHex(theme[c.key] as string));
  const templateKey = resolveTemplateKey(theme.template_key);
  const options = TEMPLATE_CUSTOMIZATIONS[templateKey];
  const styleClass = templateStyleClass(templateKey, theme.visual_options);
  const setVisual = (key: string, value: unknown) => setTheme({ ...theme, visual_options: { ...(theme.visual_options ?? {}), [key]: value } });

  const save = () => run(async () => {
    const [a, b] = await Promise.all([
      supabase.from('restaurants').update({ logo_url: logo, cover_url: cover, favicon_url: favicon }).eq('id', restaurant.id),
      supabase.from('restaurant_themes').upsert({ restaurant_id: restaurant.id, ...theme }),
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    onSaved();
  }, 'Identidade visual salva');

  return (
    <>
      <PageHeader title="Identidade visual" desc="Logo, capa, cores e estilo da sua página pública." actions={<Button loading={busy} disabled={!valid} onClick={save}>Salvar</Button>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-5 p-5">
          <ImageUpload restaurantId={restaurant.id} kind="logo" label="Logo" shape="square" value={logo} onChange={setLogo} />
          <ImageUpload restaurantId={restaurant.id} kind="cover" label="Imagem de capa" value={cover} onChange={setCover} />
          <ImageUpload restaurantId={restaurant.id} kind="favicon" label="Ícone do site (favicon)" shape="square" value={favicon} onChange={setFavicon} />
          <div className="grid grid-cols-2 gap-3">
            {COLORS.filter((c) => (options.colors as readonly string[]).includes(c.key)).map((c) => (
              <Field key={c.key} label={c.label}>
                <div className="flex items-center gap-2">
                  <input type="color" aria-label={c.label} value={isHex(theme[c.key] as string) ? (theme[c.key] as string) : '#000000'}
                    onChange={(e) => setTheme({ ...theme, [c.key]: e.target.value })} className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-neutral-200 bg-white p-1" />
                  <input value={theme[c.key] as string} maxLength={7} onChange={(e) => setTheme({ ...theme, [c.key]: e.target.value })}
                    className="h-10 w-full rounded-lg border border-neutral-200 px-2 font-mono text-xs uppercase" aria-label={`${c.label} (hex)`} />
                </div>
              </Field>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {options.font && <Field label="Fonte">
              <Select value={theme.font} onChange={(e) => setTheme({ ...theme, font: e.target.value as ThemeRow['font'] })}>
                <option value="system">Moderna (sistema)</option><option value="serif">Clássica (serifada)</option><option value="mono">Técnica (monoespaçada)</option>
              </Select>
            </Field>}
            {options.radius && <Field label="Arredondamento">
              <Select value={theme.radius} onChange={(e) => setTheme({ ...theme, radius: e.target.value as ThemeRow['radius'] })}>
                <option value="sm">Discreto</option><option value="md">Médio</option><option value="lg">Suave</option><option value="xl">Bem arredondado</option>
              </Select>
            </Field>}
          </div>
          {options.font && <Field label="Importar fonte do Google" hint="A fonte será carregada do Google Fonts na página pública. Escolha uma família aprovada.">
            <Select value={theme.google_font ?? ''} onChange={(e) => setTheme({ ...theme, google_font: e.target.value || null })}>
              <option value="">Sem fonte personalizada</option>
              {GOOGLE_FONTS.map((font) => <option key={font} value={font}>{font}</option>)}
            </Select>
          </Field>}
          {options.cardStyle && <Field label="Formato do cardápio" hint="Grade = cards com foto grande (como é hoje). Lista = uma linha por item, com a foto pequena ao lado.">
            <Select value={String(theme.visual_options?.card_style ?? DEFAULT_CARD_STYLE[templateKey])}
              onChange={(e) => setVisual('card_style', e.target.value)}>
              {options.cardStyle.map((style) => <option key={style} value={style}>{style === 'grid' ? 'Grade' : style === 'list' ? 'Lista' : style === 'photo' ? 'Com foto' : style === 'compact' ? 'Compacto' : 'Padrão'}</option>)}
            </Select>
          </Field>}
          <label className="flex items-center gap-2 text-sm text-neutral-700">
            <input type="checkbox" checked={theme.visual_options?.view_toggle !== false} onChange={(e) => setVisual('view_toggle', e.target.checked)} />
            Deixar o cliente alternar entre grade e lista no cardápio
          </label>
          <label className="flex items-center gap-2 text-sm text-neutral-700">
            <input type="checkbox" checked={theme.visual_options?.show_category_numbers !== false} onChange={(e) => setVisual('show_category_numbers', e.target.checked)} />
            Exibir números ao lado das categorias
          </label>
          {options.featured && <label className="flex items-center gap-2 text-sm text-neutral-700">
            <input type="checkbox" checked={theme.visual_options?.show_featured !== false} onChange={(e) => setVisual('show_featured', e.target.checked)} />
            Mostrar seção de destaques
          </label>}
        </Card>
        <div>
          <p className="mb-2 text-xs font-medium text-neutral-500">Pré-visualização</p>
          <NfcScope page={false} theme={valid ? theme : DEFAULT_THEME} className={`n-preview ${styleClass} border border-neutral-200 shadow-sm`}>
            <div className="n-wrap">
              <header className="n-top">
                <div className="n-logo">{logo ? <img src={logo} alt="" /> : restaurant.name.slice(0, 1).toUpperCase()}</div>
                <span className="n-status on"><i aria-hidden /><span>Aberto agora</span></span>
              </header>
              <p className="n-h1">{restaurant.name}</p>
              <div className="n-cta"><span><small>Cardápio digital</small><b>Ver o cardápio</b></span><span className="n-arr" aria-hidden>→</span></div>
              <ul className="n-rows">
                <li><div className="n-row"><span><b>Avaliar no Google</b><small>Leva menos de um minuto</small></span></div></li>
                <li><div className="n-row"><span><b>Wi-Fi da casa</b><small>Toque para ver a senha</small></span></div></li>
              </ul>
              <div className="n-pills"><span className="n-pill">Instagram</span><span className="n-pill">WhatsApp</span></div>
            </div>
          </NfcScope>
        </div>
      </div>
    </>
  );
}
