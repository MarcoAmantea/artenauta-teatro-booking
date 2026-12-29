import { useEffect, useMemo, useRef, useState } from 'react';
import { browserSessionPersistence, setPersistence, onIdTokenChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { ArrowRight, CalendarDays, Check, ChevronDown, CircleAlert, CreditCard, Download,
  LogOut, Map as MapIcon, Search, Ticket, UserPlus, Users, X } from 'lucide-react';
import AuditoriumSeatMap from '../components/AuditoriumSeatMap';
import BookingDrawer, { officeSeatLabel } from './BookingDrawer';
import { getSeatMapForShow, hasOfficialSeatMap } from '../lib/seatMaps';
import { callOffice, office, watchOfficeData } from './backend';
import { useAdminCalendar } from '../lib/useUpcomingShows';

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const clock = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const compare = new Intl.Collator('it-IT', { numeric: true, sensitivity: 'base' }).compare;
const time = value => value?.toMillis?.() ?? new Date(value).getTime();
const seatName = officeSeatLabel;
const fold = text => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('it');
const emptyError = () => ({ text: '', error: false });

function useAccess() {
  const [access, setAccess] = useState({ status: office.auth ? 'loading' : 'unconfigured' });
  useEffect(() => {
    if (!office.auth) return;
    let stopWatch;
    let revision = 0;
    const stop = onIdTokenChanged(office.auth, async user => {
      const current = ++revision;
      stopWatch?.();
      if (!user) {
        setAccess({ status: 'login' });
        return;
      }
      try {
        const { claims } = await user.getIdTokenResult();
        if (current !== revision) return;
        if (claims.admin === true) {
          setAccess({ status: 'allowed', user });
          return;
        }
        stopWatch = watchOfficeData('boxOfficeStaff/' + user.uid, {
          read: member => setAccess({ status: member ? 'allowed' : 'denied', user }),
          connection: live => {
            if (!live) setAccess(previous => previous.status === 'allowed' ? previous : { status: 'offline', user });
          },
          error: () => setAccess({ status: 'denied', user }),
        });
      } catch {
        if (current === revision) setAccess({ status: 'offline', user });
      }
    });
    return () => { revision++; stop(); stopWatch?.(); };
  }, []);
  return access;
}

function Login({ status }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    event.currentTarget.elements.namedItem("password").value = "";
    setError('');
    setBusy(true);
    try {
      await setPersistence(office.auth, browserSessionPersistence);
      await signInWithEmailAndPassword(office.auth, fields.get('email').trim(), fields.get('password'));
    } catch (problem) {
      setError(problem.code === 'auth/network-request-failed' ?
        'Connessione assente. Controlla la rete e riprova.' :
        'Accesso non riuscito. Controlla email e password.');
    } finally { setBusy(false); }
  }

  return <main className="bo-login-frame">
    <section className="bo-login">
      <img src="/logo-compagnia.png" alt="Artenauta Teatro" />
      <p className="bo-eyebrow">Teatro Comunale Diana</p>
      <h1>Botteghino</h1>
      {status === 'login' && <form onSubmit={submit}>
        <label>Email <input type="email" name="email" autoComplete="username" required /></label>
        <label>Password <input type="password" name="password" autoComplete="current-password" required /></label>
        <button className="bo-primary" disabled={busy}>{busy ? 'Accesso in corso…' : 'Accedi'} <ArrowRight size={18} /></button>
        {error && <p className="bo-error" role="alert">{error}</p>}
      </form>}
      {status === 'loading' && <p role="status">Verifica dell’accesso…</p>}
      {status === 'unconfigured' && <p>Collega Firebase per accedere al botteghino.</p>}
      {status === 'denied' && <p>Chiedi a un amministratore di Artenauta di abilitare questo account al botteghino.</p>}
      {status === 'offline' && <p>Connettiti a Internet per verificare l’accesso.</p>}
      {['denied', 'offline'].includes(status) &&
        <button type="button" className="bo-quiet" onClick={() => signOut(office.auth)}>Esci dall’account</button>}
    </section>
  </main>;
}

function InstallButton() {
  const [prompt, setPrompt] = useState(null);
  const [help, setHelp] = useState(false);
  const [installed, setInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
  useEffect(() => {
    function ready(event) { event.preventDefault(); setPrompt(event); }
    function done() { setInstalled(true); setHelp(false); setPrompt(null); }
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('beforeinstallprompt', ready);
      window.removeEventListener('appinstalled', done);
    };
  }, []);

  if (installed) return null;
  async function install() {
    if (!prompt) { setHelp(open => !open); return; }
    await prompt.prompt();
    setPrompt(null);
  }
  return <div className="bo-install">
    <button type="button" className="bo-quiet" onClick={install}
      aria-expanded={prompt ? undefined : help} aria-label="Installa app" title="Installa app">
      <Download size={18} /><span>Installa</span>
    </button>
    {help && <p className="bo-install-help" role="status">Apri il menu del browser e scegli «Installa app» o «Aggiungi alla schermata Home».</p>}
  </div>;
}

function Dashboard() {
  const [dates, setDates] = useState(null);
  const [selected, setSelected] = useState('');
  const [problem, setProblem] = useState('');
  const [connection, setConnection] = useState(false);
  useEffect(() => watchOfficeData('spettacoli', {
    read: rows => setDates(rows.filter(show => hasOfficialSeatMap(show) && Number.isFinite(time(show.data)))
      .sort((a, b) => time(a.data) - time(b.data))),
    connection: setConnection,
    error: () => setProblem('Programmazione non disponibile. Ricarica l’app per riprovare.'),
  }), []);

  const {current, archive} = useAdminCalendar(dates ?? []);
  // Keep the desk on the same performance across midnight and live updates.
  const event = dates?.find(show => show.id === selected) || current[0] || archive[0];
  const eventId = event?.id;
  useEffect(() => {
    if (eventId && selected !== eventId) setSelected(eventId);
  }, [eventId, selected]);
  const archived = archive.some(show => show.id === eventId);
  return <>
    <header className="bo-top"><div className="bo-top-inner">
      <div className="bo-brand"><img src="/botteghino-icon-192.png" alt="" /><div><span>Teatro Comunale Diana</span><strong>Botteghino</strong></div></div>
      <div className="bo-top-actions">
        <InstallButton />
        <button type="button" className="bo-quiet" aria-label="Esci dal botteghino" title="Esci dal botteghino"
          onClick={() => signOut(office.auth)}><LogOut size={18} /><span>Esci</span></button>
      </div>
    </div></header>
    <main className="bo-dashboard">
      <h1 className="bo-sr">Botteghino Teatro Comunale Diana</h1>
      <div className="bo-event">
        <label htmlFor="bo-event"><CalendarDays size={18} /> Spettacolo e replica</label>
        <div className="bo-select">
          <select id="bo-event" value={event?.id || ''} disabled={!dates?.length} onChange={event => setSelected(event.target.value)}>
            {!dates?.length && <option value="">{dates ? 'Nessuno spettacolo' : 'Caricamento…'}</option>}
            {[['In programma',current], ['Archivio',archive]].map(([label,shows]) => shows.length > 0 &&
              <optgroup key={label} label={label}>
                {shows.map(show => <option key={show.id} value={show.id}>{show.titolo} · {clock.format(time(show.data))}</option>)}
              </optgroup> )}
          </select>
          <ChevronDown size={18} aria-hidden="true" />
        </div>
        {event && <p className={archived ? 'bo-event-date is-archive' : 'bo-event-date'}>{archived && 'Archivio · '}{clock.format(time(event.data))}</p>}
      </div>
      {problem && <p className="bo-error" role="alert">{problem}</p>}
      {!problem && !connection && !dates && <p className="bo-empty" role="status">Connessione alla programmazione…</p>}
      {event ? <Board key={event.id} show={event} /> :
        dates && <p className="bo-empty">Gli spettacoli con la piantina ufficiale compariranno qui.</p>}
    </main>
  </>;
}

function stateOf(row) {
  if (row.subscriber) return ['subscriber', 'Abbonato'];
  if (row.accredito) return ['credit', 'Accredito'];
  if (row.status === 'paid') return ['online', 'Pagato online'];
  if (row.status === 'manual_paid') return ['boxoffice', 'Pagato al botteghino'];
  return ['unpaid', 'Da pagare'];
}

function Board({ show }) {
  const [tab, setTab] = useState('people');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(24);
  const [filter, setFilter] = useState('all');
  const [bookingSeats, setBookingSeats] = useState([]);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [peopleLive, setPeopleLive] = useState(false);
  const [mapLive, setMapLive] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState('');
  const [activeSeat, setActiveSeat] = useState(null);
  const [pending, setPending] = useState({});
  const [feedback, setFeedback] = useState(emptyError);
  const pendingRef = useRef(new Set());

  useEffect(() => {
    let stop;
    let gone = false;
    const error = () => { if (!gone) setFailure('Impossibile collegarsi allo spettacolo.'); };
    const stopMap = watchOfficeData('showAvailability/' + show.id, {
      read: data => setAvailability(data || {}),
      connection: setMapLive, error,
    });
    callOffice('boxOfficeOpenShow', { showId: show.id }).then(() => {
      if (gone) return;
      stop = watchOfficeData('boxOfficeShows/' + show.id + '/spectators', {
        read: setRows, connection: setPeopleLive, error,
      });
    }).catch(error);
    return () => { gone = true; stop?.(); stopMap(); };
  }, [show.id, attempt]);

  useEffect(() => {
    if (!feedback.text || feedback.error) return;
    const timeout = setTimeout(() => setFeedback(emptyError()), 3500);
    return () => clearTimeout(timeout);
  }, [feedback]);

  const tickets = useMemo(() => (rows || []).flatMap(row => row.seats.map(seat => ({
    ...row, seat, seatName: seatName(seat), ...row.tickets?.[seat], person: [row.firstName, row.lastName].filter(Boolean).join(' '),
  }))).sort((a, b) => compare(a.lastName, b.lastName) || compare(a.firstName, b.firstName) ||
    compare(a.seat, b.seat)), [rows]);
  const bySeat = useMemo(() => new Map(tickets.map(ticket => [ticket.seat, ticket])), [tickets]);

  const search = fold(query.trim());
  const cashDue = tickets.filter(ticket => stateOf(ticket)[0] === 'unpaid').length;
  const collected = tickets.filter(ticket => ticket.collected).length;
  const visible = tickets.filter(ticket => {
    const matches = fold([ticket.person, ticket.lastName + ' ' + ticket.firstName, ticket.seat, ticket.seatName].join(' '));
    const unpaid = stateOf(ticket)[0] === 'unpaid';
    const inFilter = filter === 'all' || (filter === 'open' && (unpaid || !ticket.collected)) ||
      (filter === 'unpaid' && unpaid) || (filter === 'pickup' && !ticket.collected) ||
      (filter === 'collected' && ticket.collected);
    return inFilter && search.split(/\s+/).every(word => matches.includes(word));
  });
  const live = !failure && peopleLive && mapLive && !!rows;

  const mapData = useMemo(() => {
    const blocked = availability?.blockedSeats || [];
    const states = Object.fromEntries(tickets.map(ticket =>
      [ticket.seat, ticket.collected && !ticket.subscriber ? 'collected' : stateOf(ticket)[0]]));
    for (const seat of blocked) states[seat] = 'blocked';
    return {
      states,
      reserved: new Set([...(availability?.reservedSeats || []), ...bySeat.keys()]),
      subscribers: new Set(availability?.subscriberSeats || []),
      locked: new Set(availability?.lockedSeats || []),
    };
  }, [availability, bySeat, tickets]);

  async function confirm(ticket, action) {
    if (!live || pendingRef.current.has(ticket.seat)) return;
    pendingRef.current.add(ticket.seat);
    setPending(previous => ({ ...previous, [ticket.seat]: action }));
    setFeedback(emptyError());
    try {
      await callOffice('boxOfficeConfirm', { showId: show.id, id: ticket.id, seat: ticket.seat, action });
      const descriptions = { pay: 'Pagamento registrato', unpay: 'Pagamento al botteghino annullato',
        collect: 'Ritiro registrato', uncollect: 'Ritiro annullato', both: 'Pagamento e ritiro registrati' };
      setFeedback({ text: descriptions[action] + ' · ' + ticket.seatName, error: false });
    } catch (error) {
      setFeedback({ text: error.message || 'Conferma non riuscita. Riprova.', error: true });
    } finally {
      pendingRef.current.delete(ticket.seat);
      setPending(previous => ({ ...previous, [ticket.seat]: '' }));
    }
  }

  function retry() {
    setFailure('');
    setPeopleLive(false);
    setMapLive(false);
    setAttempt(value => value + 1);
  }

  const isUnavailable = seat => mapData.reserved.has(seat) || mapData.locked.has(seat) || mapData.states[seat] === 'blocked';
  const conflicts = bookingSeats.filter(isUnavailable);

  function chooseSeat(seat) {
    if (tab !== 'add' && isUnavailable(seat)) {
      setFeedback(emptyError());
      setActiveSeat(seat);
      return;
    }
    if (!live) {
      setFeedback({ text: 'Attendi la riconnessione per selezionare un posto.', error: true });
      return;
    }
    if (tab === 'add' && bookingSeats.includes(seat)) {
      setBookingSeats(current => current.filter(value => value !== seat));
      return;
    }
    if (isUnavailable(seat)) {
      setFeedback({ text: 'Posto ' + seatName(seat) + ' non disponibile.', error: true });
      return;
    }
    setFeedback(emptyError());
    setTab('add');
    setBookingSeats(current => current.includes(seat) ? current : [...current, seat]);
  }

  async function saveBooking(payload) {
    await callOffice('boxOfficeCreateBooking', payload);
    setBookingOpen(false);
    setBookingSeats([]);
    setQuery('');
    setFilter('all');
    setLimit(24);
    setTab('people');
    setFeedback({ text: 'Spettatore aggiunto · ' + payload.seats.map(seatName).join(', '), error: false });
  }

  const active = bySeat.get(activeSeat);
  return <>
    <section className="bo-workspace" aria-label="Prenotazioni dello spettacolo">
      <div className="bo-mode">
        <div className="bo-nav" role="group" aria-label="Vista">
          <button type="button" aria-pressed={tab === 'people'} onClick={() => setTab('people')}><Users size={18} /> Spettatori</button>
          <button type="button" aria-pressed={tab === 'map'} onClick={() => setTab('map')}><MapIcon size={18} /> Piantina</button>
          <button type="button" className="bo-new-tab" aria-label="Aggiungi spettatore" aria-pressed={tab === 'add'}
            onClick={() => { setTab('add'); setFeedback(emptyError()); }}><UserPlus size={18} /> Aggiungi</button>
        </div>
        <span className="bo-live" data-live={live} role="status"><i />{live ? 'In diretta' : failure ? 'Da ricollegare' : rows ? 'Connessione interrotta' : 'Sincronizzazione…'}</span>
      </div>
      {failure ? <div className="bo-empty"><p role="alert">{failure}</p><button className="bo-primary" onClick={retry}>Riprova</button></div> :
        <>
          {rows && <div className="bo-metrics">
            <span><b>{tickets.length}</b> Posti prenotati</span>
            <span><b>{cashDue}</b> Da pagare</span>
            <span><b>{collected}</b> Ritirati</span>
          </div>}
          {tab === 'people' ? <section className="bo-people" aria-label="Spettatori">
            <div className="bo-tools">
              <label className="bo-search">
                <Search size={20} aria-hidden="true" />
                <span className="bo-sr">Cerca per nome, cognome o posto</span>
                <input type="search" placeholder="Nome, cognome o posto" value={query}
                  onChange={event => { setQuery(event.target.value); setLimit(24); }} />
              </label>
              <select className="bo-filter" aria-label="Filtra gli spettatori" value={filter}
                onChange={event => { setFilter(event.target.value); setLimit(24); }}>
                <option value="all">Tutti</option><option value="open">Da gestire</option><option value="unpaid">Da pagare</option>
                <option value="pickup">Da ritirare</option><option value="collected">Ritirati</option>
              </select>
            </div>
            {rows ? (visible.length ?
              <ul className="bo-list">{visible.slice(0, limit).map(ticket =>
                <li key={ticket.seat}><TicketCard ticket={ticket} busy={pending[ticket.seat]} live={live} confirm={confirm} /></li>)}</ul> :
              <p className="bo-empty">{tickets.length ? 'Nessuno spettatore corrisponde alla ricerca o al filtro.' : 'Ancora nessuna prenotazione per questa replica.'}</p>) :
              <p className="bo-empty" role="status">Caricamento spettatori…</p>}
            {visible.length > limit && <button className="bo-more" type="button" onClick={() => setLimit(value => value + 24)}>
              Mostra altri posti ({visible.length - limit})
            </button>}
          </section> : <section className="bo-map-wrap" aria-label="Piantina della sala">
            {tab === 'add' ? <div className="bo-selection">
              <div>
                <p className="bo-map-note">{bookingSeats.length ? 'Posti selezionati' : 'Tocca uno o più posti liberi sulla piantina.'}</p>
                {bookingSeats.length > 0 && <div className="bo-selected-seats">
                  {bookingSeats.map(seat => <button key={seat} type="button" data-conflict={isUnavailable(seat)}
                    aria-label={'Togli il posto ' + seatName(seat)} onClick={() => setBookingSeats(current => current.filter(value => value !== seat))}>
                    {seatName(seat)} <X size={14} aria-hidden="true" />
                  </button>)}
                </div>}
                {conflicts.length > 0 && <p className="bo-map-note" role="status">Rimuovi i posti che nel frattempo sono stati occupati.</p>}
              </div>
              <button type="button" className="bo-primary" disabled={!live || !bookingSeats.length || conflicts.length > 0}
                onClick={() => setBookingOpen(true)}>Dati spettatore <ArrowRight size={17} /></button>
            </div> : <p className="bo-map-note">Tocca un posto libero per prenotarlo o un posto occupato per gestirlo.</p>}
            <AuditoriumSeatMap admin map={getSeatMapForShow(show)} reservedSeats={mapData.reserved}
              selectedSeats={tab === 'add' ? bookingSeats.filter(seat => !isUnavailable(seat)) : []}
              subscriberSeats={mapData.subscribers} lockedSeats={mapData.locked} adminSeatStates={mapData.states}
              onToggle={chooseSeat} />
          </section>}
        </>}
    </section>
    <BookingDrawer show={show} seats={bookingSeats} conflicts={conflicts} live={live}
      open={bookingOpen} onClose={() => setBookingOpen(false)} onSave={saveBooking} />
    {activeSeat && <SeatDialog seat={activeSeat} ticket={active} state={mapData.states[activeSeat]}
      locked={mapData.locked.has(activeSeat)} reserved={mapData.reserved.has(activeSeat)} live={live}
      feedback={feedback} busy={pending[activeSeat]} confirm={confirm} close={() => setActiveSeat(null)} />}
    {!activeSeat && feedback.text && <div className="bo-feedback" data-error={feedback.error} role={feedback.error ? 'alert' : 'status'}>
      {feedback.error ? <CircleAlert size={20} /> : <Check size={20} />}
      <span>{feedback.text}</span>
      <button type="button" aria-label="Chiudi avviso" onClick={() => setFeedback(emptyError())}><X size={16} /></button>
    </div>}
  </>;
}

function TicketSwitch({ icon: Icon, label, detail, checked, disabled, busy, onClick }) {
  return <button type="button" className="bo-ticket-switch" role="switch" aria-label={label}
    aria-checked={checked} disabled={disabled} onClick={onClick}>
    <Icon size={16} aria-hidden="true" />
    <span>{busy ? 'Salvataggio…' : detail}</span>
    <i aria-hidden="true" />
  </button>;
}

function TicketCard({ ticket, live, busy, confirm }) {
  const [status, caption] = stateOf(ticket);
  const takesPayment = status === 'unpaid' || status === 'boxoffice';
  const paid = status === 'boxoffice';
  const collected = ticket.collected === true;
  const disabled = !live || Boolean(busy);
  return <article className="bo-ticket">
    <div className="bo-ticket-info">
      <span className="bo-seat">{ticket.seatName}</span>
      <div className="bo-person">
        <h3>{ticket.person || 'Spettatore'}</h3>
        <div className="bo-tags">
          <span data-state={status}>{caption}</span>
          <span data-state={collected ? 'collected' : 'uncollected'}>{collected ? 'Ritirato' : 'Da ritirare'}</span>
          {takesPayment && Number.isSafeInteger(ticket.amountCents) && <strong>{euro.format(ticket.amountCents / 100)}</strong>}
        </div>
      </div>
    </div>
    <div className="bo-ticket-actions" role="group" aria-label={'Operazioni posto ' + ticket.seatName}>
      {takesPayment && <TicketSwitch icon={CreditCard} label={'Pagamento al botteghino, posto ' + ticket.seatName}
        detail={paid ? 'Pagato' : 'Da pagare'} checked={paid} disabled={disabled} busy={busy === 'pay' || busy === 'unpay'}
        onClick={() => confirm(ticket, paid ? 'unpay' : 'pay')} />}
      <TicketSwitch icon={Ticket} label={'Ritiro biglietto, posto ' + ticket.seatName}
        detail={collected ? 'Ritirato' : 'Da ritirare'} checked={collected} disabled={disabled}
        busy={busy === 'collect' || busy === 'uncollect'} onClick={() => confirm(ticket, collected ? 'uncollect' : 'collect')} />
      {status === 'unpaid' && !collected &&
        <button type="button" className="bo-action-both" disabled={disabled} onClick={() => confirm(ticket, 'both')}>
          <Check size={16} />{busy === 'both' ? 'Salvataggio…' : 'Paga e ritira'}</button>}
    </div>
  </article>;
}

function SeatDialog({ seat, ticket, state, locked, reserved, live, busy, confirm, close, feedback }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  const description = state === 'blocked' ? 'Posto bloccato' : locked ? 'Pagamento online in corso' :
    reserved ? 'Posto occupato. Scheda spettatore non ancora disponibile.' : 'Posto libero';
  return <dialog ref={dialog} className="bo-dialog" aria-labelledby="bo-seat-dialog"
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="bo-dialog-heading">
      <h2 id="bo-seat-dialog">Posto {seatName(seat)}</h2>
      <button type="button" className="bo-quiet" autoFocus aria-label="Chiudi scheda posto" onClick={close}><X size={22} /></button>
    </div>
    {ticket ? <TicketCard {...{ ticket, live, busy, confirm }} /> : <p>{description}</p>}
    {feedback.text && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'bo-error' : 'bo-confirmed'}>{feedback.text}</p>}
  </dialog>;
}

export default function BoxOffice() {
  const access = useAccess();
  return access.status === 'allowed' ? <Dashboard key={access.user.uid} /> : <Login status={access.status} />;
}
