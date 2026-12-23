import { useRef } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button, useAction } from './ui';
import { uploadImage } from '../lib/data';
import { cn } from '../lib/utils';

/** Upload com validação (tipo/tamanho) e pré-visualização. Retorna a URL pública via onChange. */
export function ImageUpload({ restaurantId, kind, value, onChange, label, shape = 'wide', disabled }: {
  restaurantId: string; kind: 'logo' | 'cover' | 'product' | 'favicon'; value: string | null; onChange(url: string | null): void;
  label: string; shape?: 'wide' | 'square'; disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { run, busy } = useAction();

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const url = await run(() => uploadImage(restaurantId, kind, file));
    if (url) onChange(url);
    if (input.current) input.current.value = '';
  };

  return (
    <div>
      <span className="mb-1 block text-xs font-medium tracking-wide text-neutral-600">{label}</span>
      <div className="flex items-center gap-3">
        <div className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-neutral-300 bg-neutral-50',
          shape === 'wide' ? 'h-24 w-40' : 'h-24 w-24')}>
          {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-neutral-400" />}
        </div>
        <div className="flex flex-col gap-2">
          <input ref={input} type="file" accept={kind === 'favicon' ? 'image/png,image/webp' : 'image/jpeg,image/png,image/webp'} hidden onChange={(e) => pick(e.target.files?.[0])} />
          <Button variant="secondary" size="sm" loading={busy} disabled={disabled} onClick={() => input.current?.click()}>
            {value ? 'Trocar imagem' : 'Enviar imagem'}
          </Button>
          {value && <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}><Trash2 className="h-3.5 w-3.5" />Remover</Button>}
          <span className="text-[11px] text-neutral-400">{kind === 'favicon' ? 'PNG ou WebP quadrado · ideal 512×512 px' : 'JPG, PNG ou WebP · até 5 MB'}</span>
        </div>
      </div>
    </div>
  );
}
