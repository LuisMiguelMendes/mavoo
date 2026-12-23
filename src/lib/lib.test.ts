import { describe, expect, it } from 'vitest';
import { addLine, buildLine, lineKey, parseStored, removeLine, setQty, subtotal, total, totalItems, unitPrice } from './comanda';
import { isOpenNow, isValidTime, sanitizeHours, todayLabel } from './hours';
import { buildUrls, detectTenant } from './tenant';
import { contrastOn, formatMoney, normalizeWhatsapp, parseMoney, safeUrl, slugify, validateImage, isValidDomain } from './utils';
import { wifiQrString } from './wifi';
import { project, rubberband } from './spring';
import { memberCan } from './permissions';
import { friendlyError } from './data';
import type { PublicOption, PublicProduct } from './types';

const prod: PublicProduct = {
  id: 'p1', category_id: 'c1', name: 'Chopp', description: null, price_cents: 1200, promo_price_cents: 900,
  ingredients: [], is_available: true, is_featured: false, images: [], tags: [], options: [],
};
const big: PublicOption = { id: 'v1', kind: 'variation', name: '500ml', price_cents: 1800 };
const bacon: PublicOption = { id: 'a1', kind: 'addon', name: 'Bacon', price_cents: 300 };
const queijo: PublicOption = { id: 'a2', kind: 'addon', name: 'Queijo', price_cents: 250 };

describe('mensagens de erro públicas', () => {
  it('não repassa detalhes internos do Postgres ou Supabase', () => {
    expect(friendlyError({ message: 'violates secret_constraint on private_table: token=abc123', code: 'XX000' }))
      .not.toContain('secret_constraint');
    expect(friendlyError({ message: 'violates secret_constraint on private_table: token=abc123', code: 'XX000' }))
      .not.toContain('abc123');
  });
});

describe('comanda informativa', () => {
  it('usa o preço promocional quando existe', () => expect(unitPrice(prod, null, [])).toBe(900));
  it('variação substitui o preço base e adicionais somam', () => expect(unitPrice(prod, big, [bacon, queijo])).toBe(1800 + 300 + 250));
  it('variação sem preço mantém o preço do produto', () => {
    const lemon: PublicOption = { id: 'l', kind: 'variation', name: 'Limão', price_cents: 0 };
    expect(unitPrice(prod, lemon, [bacon])).toBe(900 + 300);
  });
  it('observações diferentes viram linhas diferentes e são limpas', () => {
    let l = addLine([], buildLine(prod, null, [], 1, '  sem   maionese '));
    expect(l[0].note).toBe('sem maionese');
    l = addLine(l, buildLine(prod, null, [], 1, 'Sem maionese'));
    expect(l).toHaveLength(1);
    expect(l[0].qty).toBe(2);
    l = addLine(l, buildLine(prod, null, []));
    expect(l).toHaveLength(2);
  });
  it('mesma combinação soma quantidade, combinação diferente cria nova linha', () => {
    let l = addLine([], buildLine(prod, null, [bacon]));
    l = addLine(l, buildLine(prod, null, [bacon]));
    expect(l).toHaveLength(1);
    expect(l[0].qty).toBe(2);
    l = addLine(l, buildLine(prod, null, [bacon, queijo]));
    expect(l).toHaveLength(2);
  });
  it('a ordem dos adicionais não altera a chave', () => expect(lineKey('p', null, ['b', 'a'])).toBe(lineKey('p', null, ['a', 'b'])));
  it('altera quantidades, remove ao chegar em 0 e calcula subtotal/total', () => {
    let l = addLine([], buildLine(prod, null, []));
    l = addLine(l, buildLine(prod, big, [], 2));
    expect(subtotal(l)).toBe(900 + 1800 * 2);
    expect(total(l)).toBe(subtotal(l));
    expect(totalItems(l)).toBe(3);
    l = setQty(l, l[0].key, 4);
    expect(l[0].qty).toBe(4);
    l = setQty(l, l[0].key, 0);
    expect(l).toHaveLength(1);
    expect(removeLine(l, l[0].key)).toEqual([]);
  });
  it('limita a quantidade máxima', () => expect(setQty(addLine([], buildLine(prod, null, [])), lineKey('p1', null, []), 500)[0].qty).toBe(99));
  it('ignora dados adulterados no armazenamento local', () => {
    expect(parseStored('lixo')).toEqual([]);
    expect(parseStored('{"a":1}')).toEqual([]);
    expect(parseStored(JSON.stringify([{ key: 'x', productId: 'p', name: 'n', unitCents: -5, qty: 1, addons: [] }]))).toEqual([]);
    const ok = buildLine(prod, null, []);
    expect(parseStored(JSON.stringify([ok]))).toEqual([ok]);
  });
});

describe('horário de funcionamento', () => {
  const tz = 'America/Sao_Paulo';
  const h = { sat: [{ open: '11:00', close: '23:00' }] };
  it('aberto dentro do intervalo (sábado 12:00 local)', () => expect(isOpenNow(h, tz, new Date('2026-10-31T15:00:00Z'))).toEqual({ hasHours: true, open: true }));
  it('fechado fora do intervalo (sábado 23:30 local)', () => expect(isOpenNow(h, tz, new Date('2026-11-01T02:30:00Z')).open).toBe(false));
  it('horário que vira a madrugada continua aberto no dia seguinte', () => {
    const night = { sat: [{ open: '18:00', close: '02:00' }] };
    expect(isOpenNow(night, tz, new Date('2026-11-01T04:30:00Z')).open).toBe(true); // dom 01:30
    expect(isOpenNow(night, tz, new Date('2026-11-01T06:30:00Z')).open).toBe(false); // dom 03:30
  });
  it('sem horários cadastrados não exibe status', () => expect(isOpenNow({}, tz).hasHours).toBe(false));
  it('rótulo do dia e validação de horas', () => {
    expect(todayLabel(h, tz, new Date('2026-10-31T15:00:00Z'))).toBe('Hoje: 11:00–23:00');
    expect(todayLabel(h, tz, new Date('2026-10-30T15:00:00Z'))).toBe('Fechado hoje');
    expect(isValidTime('23:59')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('12:60')).toBe(false);
    expect(sanitizeHours({ mon: [{ open: '09:00', close: '09:00' }, { open: '09:00', close: '18:00' }] })).toEqual({ mon: [{ open: '09:00', close: '18:00' }] });
  });
});

describe('identificação do tenant pelo domínio', () => {
  const root = 'plataforma.com.br';
  it('domínio raiz, www, localhost e vercel.app são a plataforma', () => {
    for (const h of ['plataforma.com.br', 'www.plataforma.com.br', 'localhost:5173', 'meu-app.vercel.app', '127.0.0.1'])
      expect(detectTenant(h, root).kind).toBe('platform');
  });
  it('subdomínio resolve por slug', () => expect(detectTenant('barcentral.plataforma.com.br', root)).toEqual({ kind: 'slug', slug: 'barcentral' }));
  it('slug.localhost funciona em desenvolvimento', () => expect(detectTenant('barcentral.localhost:5173', '')).toEqual({ kind: 'slug', slug: 'barcentral' }));
  it('domínio próprio resolve por host', () => expect(detectTenant('WWW.BarCentral.com.br', root)).toEqual({ kind: 'domain', host: 'www.barcentral.com.br' }));
  it('subdomínios reservados não viram restaurante', () => expect(detectTenant('admin.plataforma.com.br', root).kind).toBe('platform'));
});

describe('URLs públicas e de QR/NFC', () => {
  const base = { slug: 'bar', platformDomain: 'plataforma.com.br', origin: 'http://localhost:5173' };
  it('prioriza o domínio principal ativo', () => {
    const u = buildUrls({ ...base, domains: [{ domain: 'a.com', status: 'active', is_primary: false }, { domain: 'www.bar.com', status: 'active', is_primary: true }] });
    expect(u.home).toBe('https://www.bar.com');
    expect(u.tokenUrl('abc', 'nfc')).toBe('https://www.bar.com/t/abc?src=nfc');
  });
  it('ignora domínios não ativos e cai na rota /r/ da plataforma', () =>
    expect(buildUrls({ ...base, domains: [{ domain: 'x.com', status: 'pending', is_primary: true }] }).home).toBe('https://plataforma.com.br/r/bar'));
  it('sem domínio da plataforma usa /r/slug', () => expect(buildUrls({ ...base, platformDomain: '', domains: [] }).tokenUrl('t')).toBe('http://localhost:5173/r/bar/t/t'));
});

describe('utilitários e segurança de entrada', () => {
  it('slugify remove acentos e símbolos', () => expect(slugify('  Bar & Grill do Zé — Centro! ')).toBe('bar-grill-do-ze-centro'));
  it('converte valores monetários pt-BR', () => {
    expect(parseMoney('12,50')).toBe(1250);
    expect(parseMoney('R$ 1.250,00')).toBe(125000);
    expect(parseMoney('9')).toBe(900);
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('-3')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
  it('formata moeda', () => expect(formatMoney(1250).replace(/\s/g, ' ')).toBe('R$ 12,50'));
  it('bloqueia esquemas perigosos em URLs (XSS)', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,<script>')).toBeNull();
    expect(safeUrl('https://instagram.com/bar')).toBe('https://instagram.com/bar');
    expect(safeUrl('nao é url')).toBeNull();
  });
  it('normaliza WhatsApp', () => {
    expect(normalizeWhatsapp('(31) 99999-8888')).toBe('5531999998888');
    expect(normalizeWhatsapp('+55 31 99999-8888')).toBe('5531999998888');
    expect(normalizeWhatsapp('123')).toBeNull();
  });
  it('valida uploads de imagem', () => {
    expect(validateImage({ type: 'image/png', size: 1000 }).ok).toBe(true);
    expect(validateImage({ type: 'image/svg+xml', size: 1000 }).ok).toBe(false);
    expect(validateImage({ type: 'application/pdf', size: 1000 }).ok).toBe(false);
    expect(validateImage({ type: 'image/jpeg', size: 6 * 1024 * 1024 }).ok).toBe(false);
  });
  it('valida domínios', () => {
    expect(isValidDomain('www.barcentral.com.br')).toBe(true);
    expect(isValidDomain('barcentral')).toBe(false);
    expect(isValidDomain('bar central.com')).toBe(false);
  });
  it('escolhe texto legível sobre a cor primária', () => {
    expect(contrastOn('#ffffff')).toBe('#000000');
    expect(contrastOn('#111827')).toBe('#ffffff');
  });
});

describe('Wi-Fi', () => {
  it('gera a string do QR de conexão com escape', () => {
    expect(wifiQrString({ ssid: 'Bar;Central', password: 'a:b,c', security: 'WPA' })).toBe('WIFI:T:WPA;S:Bar\\;Central;P:a\\:b\\,c;;');
    expect(wifiQrString({ ssid: 'Aberta', security: 'nopass', hidden: true })).toBe('WIFI:T:nopass;S:Aberta;H:true;;');
  });
});

describe('permissões (espelham o RLS)', () => {
  it('admin tem tudo; funcionário só o concedido', () => {
    expect(memberCan({ role: 'admin', permissions: {} }, 'wifi')).toBe(true);
    expect(memberCan({ role: 'staff', permissions: { menu: true } }, 'menu')).toBe(true);
    expect(memberCan({ role: 'staff', permissions: { menu: true } }, 'wifi')).toBe(false);
    expect(memberCan(undefined, 'menu')).toBe(false);
  });
});

describe('física de gestos (apple-design)', () => {
  it('projeção de momento segue a fórmula do WWDC', () => {
    expect(project(0)).toBe(0);
    expect(project(1000)).toBeCloseTo(499, 0); // 1·0.998/0.002
    expect(project(-1000)).toBeCloseTo(-499, 0);
  });
  it('rubber-band é monotônico, resiste ao arrasto e tem assíntota na dimensão', () => {
    const a = rubberband(50, 600), b = rubberband(200, 600), c = rubberband(5000, 600);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    expect(c).toBeLessThan(600); // assíntota = dimensão
    expect(a).toBeLessThan(50); // sempre resiste (menos que o arrasto)
    expect(rubberband(0, 600)).toBe(0);
  });
});

import { moveId } from './utils';
describe('reordenação', () => {
  it('move para cima/baixo e respeita as bordas', () => {
    expect(moveId(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveId(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(moveId(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveId(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
});
