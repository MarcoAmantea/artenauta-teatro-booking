import {useState} from 'react';
import {Check, IdCard} from 'lucide-react';
import {invoke} from '../lib/backend';
import {reducedSeatPrice} from '../lib/tariffs';
import policy from '../../functions/booking-policy.json';

const euro = new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'});

export default function ReductionCheck({booking, seat, onSaved}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const price = reducedSeatPrice(booking,seat);
  if (!price) return null;
  const verified = price.reductionVerified === true;

  async function toggle(event) {
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await invoke('adminSetReductionVerified',{id:booking.id,seat,verified:!verified});
      onSaved(booking.id,seat,result.verified);
    } catch (error) {
      setError(error.message || 'Salvataggio non riuscito. Riprova.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="ar-reduction-check" data-verified={verified}>
    <div>
      <strong>{price.label || policy.ticketLabels[price.category] || 'Ridotto'}</strong>
      {price.requirement && <small>{price.requirement}</small>}
      <span>{verified ? 'Requisito verificato' : 'Requisito da verificare'}</span>
      {!verified && price.topUpCents > 0 && <small>Se il requisito manca, integrazione di {euro.format(price.topUpCents / 100)} prevista.</small>}
    </div>
    <button type="button" disabled={busy} onClick={toggle}
      aria-label={(verified ? 'Annulla verifica per il posto ' : 'Segna come verificato il posto ') + seat}>
      {verified ? <Check size={17} aria-hidden="true"/> : <IdCard size={17} aria-hidden="true"/>}
      {busy ? 'Salvataggio…' : verified ? 'Annulla verifica' : 'Segna come verificato'}
    </button>
    {error && <p role="alert">{error}</p>}
  </div>;
}
