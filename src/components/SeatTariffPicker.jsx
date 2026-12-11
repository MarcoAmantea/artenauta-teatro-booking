import policy from '../../functions/booking-policy.json';
import {availableReductions} from '../lib/tariffs';

const euro = new Intl.NumberFormat('it-IT', {style:'currency', currency:'EUR'});

export default function SeatTariffPicker({show, seats, choices, onChange, online = false, disabled = false}) {
  const fee = online ? policy.onlineFeePerSeatCents : 0;
  const rates = availableReductions(show);
  const options = [{id:'full',label:'Intero',priceCents:show.prezzoBase},...rates];
  return (
    <fieldset className="ar-seat-tariffs" disabled={disabled}>
      <legend>Tariffa per ogni posto</legend>
      <div className="ar-seat-tariff-list">
        {seats.map(seat => {
          const selected=rates.find(rate=>rate.id===choices[seat]);
          return <div key={seat}>
            <label className="ar-seat-tariff">
              <span>Posto <strong>{seat}</strong></span>
              <select aria-label={'Tariffa per il posto ' + seat} value={selected?.id || 'full'}
                aria-describedby={selected ? 'ar-tariff-condition-'+seat : undefined}
                onChange={event => onChange(seat, event.target.value)}>
                {options.map(rate => (
                  <option key={rate.id} value={rate.id}>{rate.label} · {euro.format((rate.priceCents+fee)/100)}</option>
                ))}
              </select>
            </label>
            {selected && <p id={'ar-tariff-condition-'+seat} className="ar-tariff-condition">
              {selected.requirement}
              {show.integrazioneRidotti && <> Se manca il requisito, il botteghino può chiedere {euro.format((show.prezzoBase-selected.priceCents)/100)} di differenza.</>}
            </p>}
          </div>;
        })}
      </div>
    </fieldset>
  );
}
