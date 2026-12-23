import { useState } from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useData } from '../../lib/data';
import { wifiQrString } from '../../lib/wifi';
import { Button, Card, ErrorBox, Field, Input, Loading, PageHeader, Select, Toggle, useAction } from '../../components/ui';
import { QrImage } from '../../components/QrImage';
import { useManager } from '../admin/ctx';

interface W { ssid: string; password: string | null; security: 'WPA' | 'WEP' | 'nopass'; hidden: boolean; enabled: boolean }
const EMPTY: W = { ssid: '', password: '', security: 'WPA', hidden: false, enabled: true };

export default function WifiSection() {
  const { restaurant } = useManager();
  const { data, loading, error, reload } = useData(async () => {
    const { data: w, error: e } = await supabase.from('wifi_settings').select('ssid, password, security, hidden, enabled').eq('restaurant_id', restaurant.id).maybeSingle();
    if (e) throw e;
    return { exists: !!w, w: (w as W | null) ?? EMPTY };
  }, [restaurant.id]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error ?? 'Sem dados'} onRetry={reload} />;
  return <Form key={restaurant.id} initial={data.w} exists={data.exists} onChanged={reload} />;
}

function Form({ initial, exists, onChanged }: { initial: W; exists: boolean; onChanged(): void }) {
  const { restaurant } = useManager();
  const [w, setW] = useState<W>({ ...initial, password: initial.password ?? '' });
  const [show, setShow] = useState(false);
  const { run, busy } = useAction();

  const save = () => run(async () => {
    const ssid = w.ssid.trim();
    if (!ssid) throw new Error('Informe o nome da rede (SSID).');
    if (ssid.length > 32) throw new Error('O nome da rede pode ter no máximo 32 caracteres.');
    if (w.security !== 'nopass' && (w.password ?? '').length > 63) throw new Error('A senha pode ter no máximo 63 caracteres.');
    const { error: e } = await supabase.from('wifi_settings').upsert({
      restaurant_id: restaurant.id, ssid, password: w.security === 'nopass' ? null : (w.password ?? '') || null,
      security: w.security, hidden: w.hidden, enabled: w.enabled,
    });
    if (e) throw e;
    onChanged();
  }, 'Wi-Fi salvo');

  const remove = async () => {
    if (!window.confirm('Remover as configurações de Wi-Fi?')) return;
    await run(async () => { const { error: e } = await supabase.from('wifi_settings').delete().eq('restaurant_id', restaurant.id); if (e) throw e; onChanged(); }, 'Wi-Fi removido');
  };

  return (
    <>
      <PageHeader title="Wi-Fi" desc="Na página pública, o cliente copia a senha com um toque ou escaneia o QR Code para conectar."
        actions={<>{exists && <Button variant="ghost" onClick={remove}><Trash2 className="h-4 w-4" />Remover</Button>}<Button loading={busy} onClick={save}>Salvar</Button></>} />
      <div className="grid gap-4 md:grid-cols-[1fr_240px]">
        <Card className="space-y-4 p-5">
          <label className="flex items-center justify-between text-sm font-medium">Exibir Wi-Fi na página<Toggle label="Exibir Wi-Fi" checked={w.enabled} onChange={(v) => setW({ ...w, enabled: v })} /></label>
          <Field label="Nome da rede (SSID)"><Input value={w.ssid} maxLength={32} onChange={(e) => setW({ ...w, ssid: e.target.value })} autoComplete="off" /></Field>
          <Field label="Segurança">
            <Select value={w.security} onChange={(e) => setW({ ...w, security: e.target.value as W['security'] })}>
              <option value="WPA">WPA/WPA2/WPA3</option><option value="WEP">WEP</option><option value="nopass">Rede aberta (sem senha)</option>
            </Select>
          </Field>
          {w.security !== 'nopass' && (
            <Field label="Senha">
              <div className="relative">
                <Input type={show ? 'text' : 'password'} value={w.password ?? ''} maxLength={63} autoComplete="off" className="pr-10" onChange={(e) => setW({ ...w, password: e.target.value })} />
                <button type="button" aria-label={show ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setShow(!show)} className="absolute right-2 top-2.5 text-neutral-500">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
              </div>
            </Field>
          )}
          <label className="flex items-center justify-between text-sm">Rede oculta<Toggle label="Rede oculta" checked={w.hidden} onChange={(v) => setW({ ...w, hidden: v })} /></label>
        </Card>
        <Card className="flex flex-col items-center p-5 text-center">
          <p className="mb-3 text-xs font-medium text-neutral-500">QR Code de conexão</p>
          {w.ssid.trim() ? <QrImage value={wifiQrString({ ssid: w.ssid, password: w.password, security: w.security, hidden: w.hidden })} size={176} /> : <div className="flex h-44 w-44 items-center justify-center rounded-lg bg-neutral-50 text-xs text-neutral-400">Informe a rede</div>}
          <p className="mt-3 text-xs text-neutral-500">Compatível com a câmera de iPhone e da maioria dos Androids.</p>
        </Card>
      </div>
    </>
  );
}
