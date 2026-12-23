import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Accessibility, Maximize2, Minus, Plus, Star } from 'lucide-react';
import { getSeatPlan, getSeatView } from '../lib/seatMaps';
import './auditorium-seat-map.css';

const adminStatusLabels = {
  available: 'Libero', online: 'Pagato online', boxoffice: 'Pagato al botteghino',
  collected: 'Biglietto ritirato', credit: 'Accredito', unpaid: 'Non pagato',
  locked: 'In pagamento', blocked: 'Bloccato', selected: 'Selezionato',
  reserved: 'Occupato', subscriber: 'Riservato a un abbonato',
};
const touchDistance = touches => Math.hypot(
  touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY,
);

export default function AuditoriumSeatMap({
  map, selectedSeats = [], reservedSeats = new Set(), lockedSeats = new Set(), subscriberSeats = new Set(),
  onToggle, occupiedSeatEntries, admin = false, adminSeatStates = {},
}) {
  const plan = getSeatPlan(map);
  const viewport = useRef(null);
  const frame = useRef(null);
  const zoomAnchor = useRef(null);
  const pinch = useRef(null);
  const suppressClick = useRef(false);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0, wide: false });
  const [sector, setSector] = useState('all');
  const [zoom, setZoom] = useState(1);

  const requestedSector = plan.layout.sectors.find(({ id }) => id === sector);
  const activeSector = requestedSector?.id || 'all';
  const view = getSeatView(plan, activeSector);
  const widthFit = dimensions.width / view.width;
  const heightFit = Math.max(380, dimensions.height * 0.74) / plan.height;
  const desktopFit = dimensions.width / plan.width;
  const fit = Math.min(widthFit, dimensions.wide ? Math.max(heightFit, desktopFit) : heightFit);
  const scale = fit * zoom;
  const maxZoom = fit ? Math.max(4, 1.12 / fit) : 4;
  const selectedIds = new Set(selectedSeats);

  useLayoutEffect(() => {
    const element = viewport.current;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const measure = () => setDimensions({ width: element.offsetWidth, height: window.innerHeight, wide: desktop.matches });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    if (!anchor || !frame.current) return;
    const element = viewport.current;
    const bounds = frame.current.getBoundingClientRect();
    element.scrollLeft += bounds.left + anchor.x * scale - anchor.clientX;
    element.scrollTop += bounds.top + anchor.y * scale - anchor.clientY;
    zoomAnchor.current = null;
  }, [scale]);

  function zoomTo(next, point) {
    const element = viewport.current;
    const bounded = Math.max(1, Math.min(maxZoom, next));
    if (!scale || bounded === zoom) return;
    if (bounded === 1) {
      zoomAnchor.current = null;
      element.scrollTo(0, 0);
    } else {
      const area = element.getBoundingClientRect();
      const bounds = frame.current.getBoundingClientRect();
      const clientX = point?.x ?? area.left + area.width / 2;
      const clientY = point?.y ?? area.top + area.height / 2;
      zoomAnchor.current = {
        x: (clientX - bounds.left) / scale,
        y: (clientY - bounds.top) / scale,
        clientX, clientY,
      };
    }
    setZoom(bounded);
  }

  useEffect(() => {
    const element = viewport.current;
    let animation;
    function start(event) {
      if (event.touches.length === 1) suppressClick.current = false;
      if (event.touches.length !== 2) return;
      suppressClick.current = true;
      pinch.current = { distance: Math.max(1, touchDistance(event.touches)), zoom };
      if (event.cancelable) event.preventDefault();
    }
    function move(event) {
      if (!pinch.current || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const next = pinch.current.zoom * touchDistance(event.touches) / pinch.current.distance;
      const center = {
        x: (event.touches[0].clientX + event.touches[1].clientX) / 2,
        y: (event.touches[0].clientY + event.touches[1].clientY) / 2,
      };
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(() => zoomTo(next, center));
    }
    function end(event) {
      if (event.touches.length < 2) pinch.current = null;
    }
    element.addEventListener('touchstart', start, { passive: false });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      cancelAnimationFrame(animation);
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, [zoom, scale, maxZoom, view.x]);

  function reset(nextSector = sector) {
    setSector(nextSector);
    setZoom(1);
    zoomAnchor.current = null;
    viewport.current?.scrollTo(0, 0);
  }

  function activate(event, seat) {
    if (suppressClick.current && event.detail > 0) return;
    onToggle?.(seat.id);
  }

  const stage = activeSector === 'all' ? plan.stageX : view.x + view.width / 2;
  const stageWidth = Math.min(plan.stageWidth, view.width * 0.72);
  return (
    <section className={'diana-map' + (admin ? ' diana-map-admin' : '')} aria-label="Piantina Teatro Diana">
      <header className="diana-map-heading">
        <div><strong>Teatro Comunale Diana</strong><small>{plan.layout.capacity} posti</small></div>
        <div className="diana-zoom" role="group" aria-label="Zoom piantina">
          <button type="button" aria-label="Riduci piantina" disabled={zoom <= 1} onClick={() => zoomTo(zoom / 1.6)}><Minus size={18}/></button>
          <button type="button" aria-label="Torna alla vista intera" onClick={() => reset('all')}><Maximize2 size={18}/></button>
          <button type="button" aria-label="Ingrandisci piantina" disabled={zoom >= maxZoom} onClick={() => zoomTo(zoom * 1.6)}><Plus size={18}/></button>
          <output aria-label="Livello di ingrandimento">{Math.round(zoom * 100)}%</output>
        </div>
      </header>
      <div className="diana-sectors" role="group" aria-label="Vista della piantina">
        {[{ id: 'all', label: 'Sala intera' }, ...plan.layout.sectors].map(({ id, label }) => (
          <button type="button" key={id} aria-pressed={activeSector === id} onClick={() => reset(id)}>{label}</button>
        ))}
      </div>
      <p className="diana-map-hint">Seleziona un posto. Zoom con + o due dita.</p>
      {plan.layout.accessibleSeats?.length > 0 && <p className="diana-accessibility-note">
        <Accessibility size={19} aria-hidden="true"/>
        <span>I {plan.layout.accessibleSeats.length} posti con questo simbolo sono riservati esclusivamente alle persone con disabilità.</span>
      </p>}
      <div className="diana-viewport" ref={viewport} data-zoomed={zoom > 1} tabIndex={0} role="region" aria-label="Piantina scorrevole del Teatro Diana">
        <div className="diana-fit-frame" ref={frame} style={{ width: view.width * scale, height: plan.height * scale }}>
          <div className="diana-canvas"
            style={{ width: view.width, height: plan.height, transform: 'scale(' + scale + ')' }}>
            <div className="diana-stage" style={{ left: stage - view.x, top: plan.stageY, width: stageWidth }}>PALCOSCENICO</div>
            {plan.aisleY && <div className="diana-aisle" style={{ top: plan.aisleY }}>CORRIDOIO TRASVERSALE</div>}
            {plan.rows.map(({ label, y, leftLabelX, seats }) => (
              <div className="diana-row" key={label} role="group" aria-label={'Fila ' + label}>
                {(!requestedSector || activeSector !== 'right') && <span className="diana-row-label"
                  aria-hidden="true" style={{ left: leftLabelX - view.x, top: y }}>{label}</span>}
                {(!requestedSector || activeSector === 'right') && <span className="diana-row-label"
                  aria-hidden="true" style={{ left: plan.rightLabelX - view.x, top: y }}>{label}</span>}
                {seats.filter(seat => !requestedSector || (seat.column >= requestedSector.start && seat.column < requestedSector.end)).map(seat => {
                  const { id, x, accessible } = seat;
                  const selected = selectedIds.has(id);
                  const recordedStatus = admin ? adminSeatStates[id] : undefined;
                  const subscriber = subscriberSeats.has(id) || recordedStatus === 'subscriber';
                  const occupied = reservedSeats.has(id) || subscriber;
                  const locked = lockedSeats.has(id);
                  const status = recordedStatus === 'blocked' ? 'blocked' :
                    selected && admin ? 'selected' : occupied ? (subscriber ? 'subscriber' : recordedStatus || 'reserved') :
                      locked ? 'locked' : selected ? 'selected' : 'available';
                  const number = accessible ? id.slice(-1) : id.slice(1);
                  const booking = admin && occupiedSeatEntries?.get(id);
                  const name = booking && [booking.displayFirstName, booking.displayLastName].filter(Boolean).join(' ');
                  const seatLabel = 'Fila ' + label + ', posto ' + number + (accessible ? ', riservato esclusivamente a persone con disabilità' : '') + (name ? ' · ' + name : '');
                  return (
                    <button className="diana-seat" key={id} type="button" style={{ left: x - view.x, top: y, width: plan.seatWidth, height: plan.seatHeight }}
                      data-seat-id={id} data-seat-status={status} data-accessible={accessible}
                      aria-label={seatLabel + ', ' + adminStatusLabels[status].toLowerCase()} title={seatLabel} aria-pressed={selected}
                      disabled={!admin && (occupied || locked)} onClick={event => activate(event, seat)}>
                      {accessible ? <Accessibility aria-hidden="true"/> : number}
                      {subscriber && <Star className="diana-subscriber-star" aria-hidden="true"/>}
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="diana-entrance" style={{ left: stage - view.x, top: plan.entranceY }}>INGRESSO</div>
          </div>
        </div>
      </div>
      <div className="diana-map-legend" aria-label="Legenda posti">
        {Object.entries(adminStatusLabels).filter(([status]) => (admin ? status !== 'reserved' : (['available','reserved','locked','selected'].includes(status) || (status==='subscriber' && subscriberSeats.size>0)))).map(([status, label]) => (
          <span key={status}>
            {status === 'subscriber' ? <Star className="diana-subscriber-star" size={16} aria-hidden="true"/> : <i data-seat-status={status} aria-hidden="true"/>}
            {label}
          </span>
        ))}
        {plan.layout.accessibleSeats?.length > 0 && <span className="diana-accessibility-key"><Accessibility size={16} aria-hidden="true"/>Riservato a persone con disabilità</span>}
        {selectedIds.size > 0 && <span role="status">{selectedIds.size} {selectedIds.size === 1 ? 'posto selezionato' : 'posti selezionati'}</span>}
      </div>
    </section>
  );
}
