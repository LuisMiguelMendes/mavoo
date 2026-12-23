export interface WifiInfo { ssid: string; password?: string | null; security: 'WPA' | 'WEP' | 'nopass'; hidden?: boolean }

const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

/** String no formato aceito pelos leitores de QR (WIFI:T:WPA;S:rede;P:senha;;). */
export function wifiQrString(w: WifiInfo): string {
  const parts = [`T:${w.security}`, `S:${esc(w.ssid)}`];
  if (w.security !== 'nopass' && w.password) parts.push(`P:${esc(w.password)}`);
  if (w.hidden) parts.push('H:true');
  return `WIFI:${parts.join(';')};;`;
}
