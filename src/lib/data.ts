import { useCallback, useEffect, useRef, useState } from 'react';
import { ASSETS_BUCKET, supabase } from './supabase';
import { extFromType, validateImage } from './utils';
export { moveId } from './utils';

export interface DbError { message: string; code?: string }

export function friendlyError(e: unknown): string {
  const err = e as { message?: string; code?: string } | null;
  const msg = err?.message ?? 'Erro inesperado';
  if (err?.code === '23505') return 'Já existe um registro com esses dados.';
  if (err?.code === '23503') return 'Registro relacionado não encontrado.';
  if (err?.code === '23514') return 'Algum valor informado é inválido.';
  if (err?.code === '42501' || /row-level security/i.test(msg)) return 'Você não tem permissão para esta ação.';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Sem conexão com o servidor.';
  // Supabase/Postgres errors can include schema details, constraint names, query
  // context or values. Keep them out of user-visible messages.
  return 'Não foi possível concluir a operação. Tente novamente.';
}

/** Desembrulha { data, error } do Supabase lançando um Error legível. */
export function must<T = any>(res: { data: T | null; error: DbError | null }): T {
  if (res.error) throw new Error(friendlyError(res.error));
  return res.data as T;
}

export function useData<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>({ data: null, loading: true, error: null });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fnRef.current()
      .then((data) => alive && setState({ data, loading: false, error: null }))
      .catch((e) => alive && setState({ data: null, loading: false, error: friendlyError(e) }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

/** Envia imagem para o bucket (validação no cliente + limites do bucket no servidor). Retorna URL pública. */
export async function uploadImage(restaurantId: string, kind: 'logo' | 'cover' | 'product' | 'favicon', file: File): Promise<string> {
  const v = validateImage(file);
  if (!v.ok) throw new Error(v.error);
  if (kind === 'favicon' && typeof createImageBitmap === 'function') {
    const image = await createImageBitmap(file);
    const { width, height } = image;
    image.close();
    if (width !== height || width < 32 || width > 1024) {
      throw new Error('O favicon precisa ser quadrado, entre 32×32 e 1024×1024 px.');
    }
  }
  const path = `${restaurantId}/${kind}/${crypto.randomUUID()}.${extFromType(file.type)}`;
  const { error } = await supabase.storage.from(ASSETS_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error(friendlyError(error));
  return supabase.storage.from(ASSETS_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Persiste a ordem (0..n-1) de uma lista de ids. */
export async function saveOrder(table: string, ids: string[]) {
  const results = await Promise.all(ids.map((id, i) => supabase.from(table).update({ position: i }).eq('id', id)));
  const bad = results.find((r) => r.error);
  if (bad?.error) throw new Error(friendlyError(bad.error));
}

/** Normaliza posições (0..n-1) antes de trocar, evitando empates. */
export function withPositions<T extends { position: number }>(items: T[]): T[] {
  return items.map((it, i) => ({ ...it, position: i }));
}
