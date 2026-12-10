
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, X } from 'lucide-react';
import SeatTariffPicker from '../components/SeatTariffPicker';
import { hasReductions, reductionTopUp, selectedTariffs } from '../lib/tariffs';
import { getSeatMapKey, isAccessibleSeat } from '../lib/seatMaps';

const emptyBooking = { firstName: '', lastName: '', phone: '', email: '', paid: false, collected: false };
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
export const officeSeatLabel = seat => isAccessibleSeat(seat) ? 'PMR ' + seat.slice(-1) : seat;

export default function BookingDrawer({ show, seats, conflicts, live, open, onClose, onSave }) {
  const dialog = useRef(null);
  const request = useRef(null);
  const submitting = useRef(false);
  const [values, setValues] = useState(emptyBooking);
  const [choices, setChoices] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (!open) return;
    const opener = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  const ticketChoices = selectedTariffs(show, seats, choices);
  const topUp = reductionTopUp(show, ticketChoices);
  const total = seats.reduce((sum, seat) => sum + (ticketChoices[seat] ? show.prezzoRidotto : show.prezzoBase || 0), 0);
  const disabled = busy || !live || conflicts.length > 0 || !seats.length || !Number.isSafeInteger(total) || total <= 0;

  async function submit(event) {
    event.preventDefault();
    if (disabled || submitting.current) return;
    const details = {
      showId: show.id,
      seatMapKey: getSeatMapKey(show),
      seats,
      ticketChoices,
      expectedTotalCents: total,
      expectedReducedTopUpCents: topUp,
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      phone: values.phone.trim(),
      email: values.email.trim(),
      paid: values.paid,
      collected: values.collected,
    };
    if (!details.firstName || !details.lastName) {
      setError('Inserisci nome e cognome.');
      return;
    }
    const signature = JSON.stringify(details);
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() };
    submitting.current = true;
    setError('');
    setBusy(true);
    try {
      await onSave({ ...details, requestId: request.current.id });
      request.current = null;
      setValues(emptyBooking);
      setChoices({});
    } catch (problem) {
      setError(problem.message || 'Salvataggio non riuscito. Riprova.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function back() {
    if (submitting.current) return;
    setError('');
    onClose();
  }

  function field(event) {
    const { name, value, type, checked } = event.target;
    setValues(current => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  return <dialog ref={dialog} className="bo-dialog bo-booking-dialog" aria-labelledby="bo-booking-title"
    onCancel={event => { event.preventDefault(); back(); }}>
    <form onSubmit={submit} aria-busy={busy}>
      <div className="bo-dialog-heading">
        <h2 id="bo-booking-title">Aggiungi spettatore</h2>
        <button type="button" className="bo-quiet" aria-label="Torna alla piantina" disabled={busy} onClick={back}><X size={22} /></button>
      </div>
      <p className="bo-booking-places"><strong>{seats.length === 1 ? 'Posto' : 'Posti'}</strong> {seats.map(officeSeatLabel).join(', ')}</p>
      <fieldset className="bo-booking-fields" disabled={busy}>
        <legend className="bo-sr">Dati spettatore</legend>
        <div className="bo-booking-inputs">
          <label>Nome<input name="firstName" required autoFocus autoComplete="given-name" maxLength={100} value={values.firstName} onChange={field} /></label>
          <label>Cognome<input name="lastName" required autoComplete="family-name" maxLength={100} value={values.lastName} onChange={field} /></label>
          <label><span>Telefono <small>facoltativo</small></span><input name="phone" type="tel" autoComplete="tel" maxLength={40} value={values.phone} onChange={field} /></label>
          <label><span>Email <small>facoltativa</small></span><input name="email" type="email" autoComplete="email" maxLength={254} value={values.email} onChange={field} /></label>
        </div>
        {hasReductions(show) && seats.length > 0 && <SeatTariffPicker show={show} seats={seats}
          choices={choices} onChange={(seat, category) => setChoices(current => ({...current, [seat]: category}))} />}
        {topUp > 0 && <p className="bo-field-note">Per una riduzione senza requisito è prevista una differenza di {euro.format(topUp / 100)} a posto.</p>}
        <div className="bo-booking-states">
          <label><input type="checkbox" name="paid" checked={values.paid} onChange={field} /><span><b>Pagato al botteghino</b><small>{values.paid ? 'Pagamento ricevuto' : 'Da pagare'}</small></span></label>
          <label><input type="checkbox" name="collected" checked={values.collected} onChange={field} /><span><b>Biglietto ritirato</b><small>{values.collected ? 'Consegnato' : 'Da consegnare'}</small></span></label>
        </div>
      </fieldset>
      {!busy && conflicts.length > 0 && <p className="bo-error" role="alert">Posti non più disponibili · {conflicts.map(officeSeatLabel).join(', ')}. Torna alla piantina per cambiarli.</p>}
      {!live && <p className="bo-error" role="status">Attendi la riconnessione per salvare.</p>}
      {error && <p className="bo-error" role="alert">{error}</p>}
      <div className="bo-booking-footer">
        <div className="bo-booking-total"><span>{values.paid ? 'Incasso al botteghino' : 'Totale da pagare'}</span><strong>{euro.format(total / 100)}</strong></div>
        <div className="bo-booking-buttons">
          <button type="button" className="bo-quiet" disabled={busy} onClick={back}><ArrowLeft size={17} /> Piantina</button>
          <button className="bo-primary" disabled={disabled}>{busy ? 'Salvataggio…' : 'Aggiungi spettatore'} {busy ? null : <Check size={18} />}</button>
        </div>
      </div>
      {values.email && <p className="bo-field-note">La conferma sarà inviata all’indirizzo inserito.</p>}
    </form>
  </dialog>;
}
