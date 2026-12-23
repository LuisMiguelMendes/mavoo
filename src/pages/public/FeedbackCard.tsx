import { useState } from 'react';
import { Frown, Meh, Smile, Laugh, Heart } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../../lib/data';
import { I, buzz } from './nfcKit';

const RATINGS = [
  { Icon: Frown, label: 'Ruim' },
  { Icon: Meh, label: 'Regular' },
  { Icon: Smile, label: 'Bom' },
  { Icon: Laugh, label: 'Muito bom' },
  { Icon: Heart, label: 'Ótimo' },
] as const;

/**
 * Feedback do cliente (conteúdo da gaveta "Como foi por aqui?").
 * Mesma lógica de antes: a nota e o comentário vão por RPC (`submit_feedback`) de forma privada ao restaurante;
 * quem avalia bem é convidado a deixar também uma avaliação pública no Google.
 */
export function FeedbackForm({ restaurantId, googleUrl, tableToken, onToast }: {
  restaurantId: string; googleUrl: string | null; tableToken: string | null; onToast(msg: string): void;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [contact, setContact] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (!rating) { onToast('Escolha uma nota primeiro'); buzz([20, 40, 20]); return; }
    setState('sending'); setError(null);
    const { error: e } = await supabase.rpc('submit_feedback', {
      p_restaurant_id: restaurantId, p_rating: rating, p_comment: comment.trim() || null, p_contact: contact.trim() || null, p_token: tableToken,
    });
    if (e) { setError(friendlyError(e)); setState('idle'); buzz([20, 40, 20]); } else { setState('done'); buzz(15); }
  };

  if (state === 'done') {
    return (
      <div className="n-done" aria-live="polite">
        <span className="n-table-mark">{I.check}</span>
        <p style={{ margin: 0, fontWeight: 700, fontSize: '1.1rem' }}>Obrigado pelo seu feedback!</p>
        <p style={{ margin: '.3rem 0 0' }}>Ele foi enviado de forma privada ao restaurante.</p>
        {rating >= 4 && googleUrl
          ? <div className="n-nudge" style={{ textAlign: 'left' }}>Que bom que curtiu! Ajude a gente com uma avaliação no <a href={googleUrl} target="_blank" rel="noopener noreferrer">Google</a>.</div>
          : rating > 0 && rating < 4 && <div className="n-nudge" style={{ textAlign: 'left' }}>Obrigado pela sinceridade. Vamos cuidar disso.</div>}
      </div>
    );
  }

  return (
    <>
      <p>Sua resposta vai direto para a equipe.</p>
      <div className="n-stars" role="radiogroup" aria-label="Nota de 1 a 5">
        {RATINGS.map(({ Icon, label }, index) => {
          const n = index + 1;
          return (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${label}, nota ${n} de 5`} onClick={() => { setRating(n); buzz(8); }}>
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      <textarea className="n-input" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3} placeholder="O que podemos melhorar (ou manter)?" aria-label="Comentário" />
      <input className="n-input" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={160} placeholder="Contato (opcional, se quiser retorno)" aria-label="Contato" autoComplete="name" />
      {error && <p className="n-error" role="alert">{error}</p>}
      <button type="button" className="n-btn" onClick={send} disabled={state === 'sending'}>{state === 'sending' ? 'Enviando…' : 'Enviar feedback'}</button>
    </>
  );
}
