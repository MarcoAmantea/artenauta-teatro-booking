import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Accessibility, Armchair, Check, Grid3X3, Map, X } from 'lucide-react';
import AuditoriumSeatMap from './AuditoriumSeatMap';
import layout from '../../functions/diana-official-layout.json';
import './subscriber-seat-picker.css';

const rowOf = seat => Math.max(0, layout.map.findIndex(row => row.includes(seat)));
const accessible = seat => layout.accessibleSeats.includes(seat);
const seatLabel = seat => accessible(seat) ? 'L · PMR ' + seat.slice(-1) : seat;

function RowView({ index, setIndex, selected, unavailable, choose }) {
  const row = layout.map[index];
  const free = seats => seats.filter(id => id && !unavailable.has(id)).length;
  return <div className="ms-rows">
    <div className="ms-line"><strong>Scegli la fila</strong><small>Dal palco all’ingresso</small></div>
    <div className="ms-row-buttons" role="group" aria-label="File della sala">
      {layout.rowLabels.map((label, i) => <button key={label} type="button"
        aria-label={'Fila ' + label} aria-pressed={i === index}
        disabled={!free(layout.map[i])} onClick={() => setIndex(i)}>{label}</button>)}
    </div>
    <div className="ms-line" aria-live="polite">
      <strong>Fila {layout.rowLabels[index]}</strong>
      <small>{free(row) === 1 ? '1 posto libero' : free(row) + ' posti liberi'}</small>
    </div>
    <div className="ms-sectors">
      {layout.sectors.map(sector => <div key={sector.id}>
        <h4>{sector.label}</h4>
        <div className="ms-grid">
          {row.slice(sector.start, sector.end).filter(Boolean).map(seat => {
            const pmr = accessible(seat);
            const taken = unavailable.has(seat);
            return <button key={seat} type="button" disabled={taken} data-seat-id={seat}
              aria-pressed={seat === selected} data-accessible={pmr}
              aria-label={'Posto ' + seatLabel(seat) + (pmr ? ', riservato a persone con disabilità' : '') + (taken ? ', non disponibile' : '')}
              onClick={() => choose(seat)}>
              {pmr && <Accessibility size={16}/>}{pmr ? 'PMR ' + seat.slice(-1) : seat}
            </button>;
          })}
        </div>
      </div>)}
    </div>
    {row.some(accessible) && <p className="ms-pmr">I posti PMR sono riservati alle persone con disabilità.</p>}
  </div>;
}

export function SeatSurface({ value, unavailable, onChange, adminMap }) {
  const [rows, setRows] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  const [index, setIndex] = useState(() => rowOf(value));
  const selected = unavailable.has(value) ? '' : value;
  function choose(seat) {
    if (unavailable.has(seat)) return;
    setIndex(rowOf(seat));
    onChange(seat);
  }
  return <div className="ms-surface">
    <div className="ms-view" role="group" aria-label="Vista posti">
      <button type="button" aria-pressed={!rows} onClick={() => setRows(false)}><Map size={17}/>Piantina</button>
      <button type="button" aria-pressed={rows} onClick={() => setRows(true)}><Grid3X3 size={17}/>Per fila</button>
    </div>
    {rows ? <RowView {...{index,setIndex,selected,unavailable,choose}}/> :
      <AuditoriumSeatMap map={layout.map} selectedSeats={selected ? [selected] : []}
        reservedSeats={unavailable} onToggle={choose} {...adminMap}/>}
    {(rows || !adminMap) && <div className="ms-key">
      <span>Libero</span><span>Non disponibile</span><span>Scelto</span>
    </div>}
  </div>;
}

function SeatDialog({ title, note, value, unavailable, disabled, onChange, close }) {
  const ref = useRef(null);
  const heading = useId();
  const [seat, setSeat] = useState(value);
  const taken = unavailable.has(seat);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus({preventScroll:true});
    };
  }, []);
  return createPortal(<dialog className="ms-dialog" ref={ref} aria-labelledby={heading}
    onCancel={event => {event.preventDefault(); close();}}>
    <div className="ms-header">
      <div><h3 id={heading}>{title}</h3><p>{note}</p></div>
      <button type="button" aria-label="Chiudi piantina" onClick={close}><X size={21}/></button>
    </div>
    <div className="ms-body">
      <SeatSurface value={seat} unavailable={unavailable} onChange={setSeat}/>
    </div>
    <div className="ms-footer">
      <div role="status">{taken ? seatLabel(seat)+' non disponibile' :
        seat ? <><Armchair size={21}/> {seatLabel(seat)}</> : 'Scegli un posto'}</div>
      <button type="button" disabled={!seat || taken || disabled}
        onClick={() => {onChange(seat); close();}}><Check size={18}/>Usa questo posto</button>
    </div>
  </dialog>,document.body);
}

export default function SubscriberSeatPicker({ title, note, value, onChange, disabled, unavailable }) {
  const [open, setOpen] = useState(false);
  return <div className="ms-choice">
    <button className="ms-pick" type="button" aria-haspopup="dialog" disabled={disabled}
      aria-label={title + (value ? ', cambia posto ' + seatLabel(value) : ', scegli posto')}
      onClick={() => setOpen(true)}>
      <Armchair size={18}/>{value ? seatLabel(value)+' · Cambia' : 'Scegli posto'}
    </button>
    {value && <button className="ms-clear" type="button" disabled={disabled}
      aria-label={'Togli il posto ' + seatLabel(value) + ' · ' + title} onClick={() => onChange('')}><X size={17}/></button>}
    {open && <SeatDialog {...{title,note,value,onChange,disabled}} unavailable={unavailable()} close={() => setOpen(false)}/>}
  </div>;
}
