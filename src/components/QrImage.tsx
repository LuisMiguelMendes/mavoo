import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** QR Code gerado no navegador (nenhum dado sai do dispositivo). */
export function QrImage({ value, size = 192, className }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(value, { width: size * 2, margin: 1, errorCorrectionLevel: 'M' })
      .then((u) => alive && setSrc(u))
      .catch(() => alive && setSrc(null));
    return () => { alive = false; };
  }, [value, size]);
  if (!src) return <div style={{ width: size, height: size }} className={className} />;
  return <img src={src} width={size} height={size} alt="QR Code" className={className} />;
}

/** Baixa um PNG 1024px com o QR e uma legenda (ex.: "Mesa 7") para imprimir na placa. */
export async function downloadQrPng(value: string, filename: string, caption?: string) {
  const qr = await QRCode.toDataURL(value, { width: 880, margin: 1, errorCorrectionLevel: 'M' });
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Falha ao gerar o QR Code')); img.src = qr; });
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = caption ? 1144 : 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 72, 72, 880, 880);
  if (caption) {
    ctx.fillStyle = '#111827'; ctx.font = '600 64px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(caption.slice(0, 28), 512, 1060);
  }
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = filename.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '.png';
  a.click();
}
