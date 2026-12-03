import policy from '../../functions/booking-policy.json';

const euro = new Intl.NumberFormat('it-IT', {style:'currency', currency:'EUR'});

export default function SeatTariffPicker({show, seats, choices, onChange, online = false, disabled = false}) {
  const fee = online ? policy.onlineFeePerSeatCents : 0;
  const price = category => euro.format(((category === 'full' ? show.prezzoBase : show.prezzoRidotto) + fee) / 100);
  return (
    <fieldset className="ar-seat-tariffs" disabled={disabled}>
      <legend>Tariffa per ogni posto</legend>
      <p>Under 25 e over 65 hanno la stessa tariffa ridotta.</p>
      <div className="ar-seat-tariff-list">
        {seats.map(seat => (
          <label key={seat} className="ar-seat-tariff">
            <span>Posto <strong>{seat}</strong></span>
            <select aria-label={'Tariffa per il posto ' + seat} value={choices[seat] || 'full'}
              onChange={event => onChange(seat, event.target.value)}>
              {Object.entries(policy.ticketLabels).map(([category, label]) => (
                <option key={category} value={category}>{label} · {price(category)}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
