import { useEffect, useMemo, useRef, useState } from 'react';
import { browserSessionPersistence, setPersistence, onIdTokenChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { Accessibility, ArrowRight, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CreditCard, Download,
  Eye, EyeOff, LockKeyhole, LogOut, Mail, Map as MapIcon, Search, Ticket, UserPlus, Users, X } from 'lucide-react';
import AuditoriumSeatMap from '../components/AuditoriumSeatMap';
import BookingDrawer, { officeSeatLabel } from './BookingDrawer';
import { getSeatMapForShow, getSeatPlan, hasOfficialSeatMap } from '../lib/seatMaps';
import { callOffice, office, watchOfficeData } from './backend';
import { useAdminCalendar } from '../lib/useUpcomingShows';

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const clock = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const numericDate = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric',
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
  const [reveal, setReveal] = useState(false);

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
    <div className="bo-curtain">
      <img src="/scena/logo-360w.webp" alt="Artenauta Teatro" />
      <div>
        <p className="bo-eyebrow">Teatro Comunale</p>
        <h1>Botteghino <em>Diana</em></h1>
        <p className="bo-city">Nocera Inferiore</p>
      </div>
    </div>
    <section className="bo-login">
      <div className="bo-form-inner">
        <p className="bo-eyebrow"><Ticket size={19} /> Accesso riservato</p>
        <h2>{status === 'login' ? 'Accedi' : 'Botteghino'}</h2>
        {status === 'login' && <form onSubmit={submit}>
          <label htmlFor="bo-email">Email</label>
          <div className="bo-field"><Mail size={19} />
            <input id="bo-email" type="email" name="email" autoComplete="username" autoCapitalize="none" required />
          </div>
          <label htmlFor="bo-password">Password</label>
          <div className="bo-field"><LockKeyhole size={19} />
            <input id="bo-password" type={reveal ? 'text' : 'password'} name="password" autoComplete="current-password" required />
            <button type="button" className="bo-icon" aria-label={reveal ? 'Nascondi password' : 'Mostra password'}
              onClick={() => setReveal(value => !value)}>{reveal ? <EyeOff size={20}/> : <Eye size={20}/>}</button>
          </div>
          {error && <p className="bo-error" role="alert">{error}</p>}
          <button className="bo-primary" disabled={busy}>{busy ? 'Accesso in corso…' : 'Entra nel botteghino'} <ArrowRight size={19} /></button>
        </form>}
        {status === 'loading' && <p role="status">Verifica dell’accesso…</p>}
        {status === 'unconfigured' && <p>Collega Firebase per accedere al botteghino.</p>}
        {status === 'denied' && <p>Chiedi a un amministratore di abilitare questo account al botteghino.</p>}
        {status === 'offline' && <p>Connettiti a Internet per verificare l’accesso.</p>}
        {['denied', 'offline'].includes(status) &&
          <button type="button" className="bo-quiet" onClick={() => signOut(office.auth)}>Esci dall’account</button>}
      </div>
    </section>
  </main>;
}

function ShowPicker({ current, archive, selected, onSelect, close }) {
  const dialog = useRef(null);
  const [query, setQuery] = useState('');
  const [past, setPast] = useState(() => archive.some(show => show.id === selected));
  const options = (past ? archive : current).filter(show =>
    fold([show.titolo, clock.format(time(show.data)), numericDate.format(time(show.data))].join(' ')).includes(fold(query.trim())));
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog className="bo-dialog bo-picker" ref={dialog} aria-labelledby="bo-picker-title"
    onCancel={e => { e.preventDefault(); close(); }}>
    <div className="bo-dialog-heading">
      <h2 id="bo-picker-title">Scegli lo spettacolo</h2>
      <button className="bo-icon" type="button" aria-label="Chiudi" onClick={close}><X size={21}/></button>
    </div>
    <div className="bo-nav" role="group" aria-label="Periodo">
      <button aria-pressed={!past} onClick={() => {setPast(false); setQuery('');}}>In programma</button>
      <button aria-pressed={past} onClick={() => {setPast(true); setQuery('');}}>Archivio</button>
    </div>
    <label className="bo-search"><Search size={19}/><input aria-label="Cerca spettacolo o data" type="search"
      placeholder="Titolo o data" value={query} onChange={e => setQuery(e.target.value)}/></label>
    <div className="bo-show-list">
      {options.map(show => <button key={show.id} type="button" aria-pressed={selected === show.id}
        onClick={() => onSelect(show.id)}>
        <span><strong>{show.titolo}</strong><small>{clock.format(time(show.data))}</small></span>
        {selected === show.id ? <Check size={19}/> : <ChevronRight size={18}/>}
      </button>)}
      {!options.length && <p className="bo-empty">Nessuno spettacolo trovato.</p>}
    </div>
  </dialog>;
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
  const [picker, setPicker] = useState(false);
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
    <header className="bo-top"><div className="bo-width bo-top-inner">
      <div className="bo-brand"><img src="/scena/logo-360w.webp" alt="Artenauta Teatro" />
        <h1>Botteghino <em>Diana</em></h1>
      </div>
      <div className="bo-top-actions">
        <InstallButton />
        <button type="button" className="bo-quiet" aria-label="Esci dal botteghino" title="Esci dal botteghino"
          onClick={() => signOut(office.auth)}><LogOut size={18} /><span>Esci</span></button>
      </div>
    </div></header>
    <main>
      <div className="bo-event">
        <div className="bo-width bo-event-content">
          <div className="bo-event-text">
            <p className="bo-eyebrow"><CalendarDays size={16} />{archived && 'Archivio · '}{event ? clock.format(time(event.data)) : 'Teatro Comunale Diana'}</p>
            <h2>{event?.titolo || (dates ? 'Nessuno spettacolo' : 'Caricamento…')}</h2>
          </div>
          {event && <button type="button" className="bo-change" aria-label="Cambia spettacolo" aria-haspopup="dialog" onClick={() => setPicker(true)}>
            Cambia <span>spettacolo</span><ChevronDown size={17} />
          </button>}
        </div>
      </div>
      <div className="bo-width bo-dashboard">
        {problem && <p className="bo-error" role="alert">{problem}</p>}
        {!problem && !connection && !dates && <p className="bo-empty" role="status">Connessione alla programmazione…</p>}
        {event ? <Board key={event.id} show={event} calendarLive={connection && !problem} /> :
          dates && <p className="bo-empty">Gli spettacoli con la piantina ufficiale compariranno qui.</p>}
      </div>
    </main>
    {picker && <ShowPicker current={current} archive={archive} selected={eventId} close={() => setPicker(false)}
      onSelect={id => {setSelected(id); setPicker(false);}} />}
  </>;
}

function stateOf(row) {
  if (row.subscriber) return ['subscriber', 'Abbonato'];
  if (row.accredito) return ['credit', 'Accredito'];
  if (row.status === 'paid') return ['online', 'Pagato online'];
  if (row.status === 'manual_paid') return ['boxoffice', 'Pagato in cassa'];
  return ['unpaid', 'Da pagare'];
}

function Board({ show, calendarLive }) {
  const [rowMode, setRowMode] = useState(false);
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
  const words = search.split(/\s+/);
  const cashDue = tickets.filter(ticket => stateOf(ticket)[0] === 'unpaid').length;
  const collected = tickets.filter(ticket => ticket.collected).length;
  const visible = tickets.filter(ticket => {
    const matches = fold([ticket.person, ticket.lastName + ' ' + ticket.firstName, ticket.seat, ticket.seatName].join(' '));
    const unpaid = stateOf(ticket)[0] === 'unpaid';
    const inFilter = filter === 'all' || (filter === 'open' && (unpaid || !ticket.collected)) ||
      (filter === 'unpaid' && unpaid) || (filter === 'pickup' && !ticket.collected) ||
      (filter === 'collected' && ticket.collected);
    return inFilter && words.every(word =>
      /^[a-z]\d+$/.test(word) ? fold(ticket.seatName) === word : matches.includes(word));
  });
  const live = calendarLive && !failure && peopleLive && mapLive && !!rows;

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

  const isUnavailable = seat => mapData.reserved.has(seat) || mapData.subscribers.has(seat) || mapData.locked.has(seat) || mapData.states[seat] === 'blocked';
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
  const filters = [
    ['all', 'Tutti', tickets.length], ['unpaid', 'Da pagare', cashDue],
    ['pickup', 'Da ritirare', tickets.length - collected], ['collected', 'Ritirati', collected],
  ];
  const inspect = seat => { setFeedback(emptyError()); setActiveSeat(seat); };
  const clearSeats = () => { setBookingSeats([]); setFeedback(emptyError()); };
  const map = getSeatMapForShow(show);
  const free = map.flat().filter(id => id && !isUnavailable(id)).length;

  return <>
    <section className="bo-workspace" aria-label="Prenotazioni dello spettacolo">
      <div className="bo-mode">
        <div className="bo-nav" role="group" aria-label="Vista">
          <button type="button" aria-pressed={tab === 'people'} onClick={() => { setTab('people'); setFeedback(emptyError()); }}><Users size={18} /> Spettatori</button>
          <button type="button" aria-pressed={tab === 'map'} onClick={() => { setTab('map'); setFeedback(emptyError()); }}><MapIcon size={18} /> Piantina</button>
        </div>
        <span className="bo-live" data-live={live} role="status"><i />{live ? 'In diretta' : failure ? 'Da ricollegare' : rows ? 'Connessione interrotta' : 'Sincronizzazione…'}</span>
        <button type="button" className="bo-primary bo-new-tab" aria-label="Aggiungi spettatore" aria-pressed={tab === 'add'}
          onClick={() => {
            if (tab !== 'add') setRowMode(window.matchMedia('(max-width: 740px)').matches);
            setTab('add');
            setFeedback(emptyError());
          }}><UserPlus size={18} /> Aggiungi{bookingSeats.length ? ' (' + bookingSeats.length + ')' : <span>spettatore</span>}</button>
      </div>
      {failure ? <div className="bo-empty"><p role="alert">{failure}</p><button className="bo-primary" onClick={retry}>Riprova</button></div> :
        tab === 'people' ? <section className="bo-people" aria-label="Spettatori">
          <div className="bo-tools">
            <label className="bo-search">
              <Search size={20} aria-hidden="true" />
              <span className="bo-sr">Cerca per nome, cognome o posto</span>
              <input type="search" placeholder="Nome, cognome o posto" value={query}
                onChange={event => { setQuery(event.target.value); setLimit(24); }} />
            </label>
            <div className="bo-filters" role="group" aria-label="Filtra gli spettatori">
              {filters.map(([id,label,count]) =>
                <button key={id} type="button" aria-pressed={filter === id} data-id={id}
                  onClick={() => { setFilter(id); setLimit(24); }}>
                  {label}<b>{rows ? count : '–'}</b>
                </button>)}
            </div>
          </div>
          <div className="bo-result-bar">
            <span role="status">{rows && (visible.length === 1 ? '1 posto' : visible.length + ' posti')}{rows && search && (visible.length === 1 ? ' trovato' : ' trovati')}</span>
            <label><input type="checkbox" checked={filter === 'open'} onChange={e => {setFilter(e.target.checked ? 'open' : 'all');setLimit(24);}}/>Solo da gestire</label>
          </div>
          {rows ? (visible.length ? <>
            <div className="bo-columns" aria-hidden="true"><span>Posto</span><span>Spettatore</span><span>Pagamento</span><span>Biglietto</span><span>Operazioni</span></div>
            <ul className="bo-list">{visible.slice(0, limit).map(ticket =>
              <li key={ticket.seat}><TicketCard ticket={ticket} busy={pending[ticket.seat]} live={live}
                confirm={confirm} inspect={() => inspect(ticket.seat)} /></li>)}</ul>
          </> : <div className="bo-empty"><Users size={30} />
            <p>{tickets.length ? 'Nessun posto corrisponde alla ricerca.' : 'Ancora nessuna prenotazione per questa replica.'}</p>
            {(query || filter !== 'all') && <button className="bo-quiet" onClick={() => {setQuery(''); setFilter('all');}}>Azzera filtri</button>}
          </div>) : <p className="bo-empty" role="status">Caricamento spettatori…</p>}
          {visible.length > limit && <button className="bo-more bo-quiet" type="button" onClick={() => setLimit(value => value + 24)}>
            Mostra altri posti ({visible.length - limit}) <ChevronDown size={16}/>
          </button>}
        </section> : <section className="bo-map-wrap" aria-label="Piantina della sala">
          <div className="bo-map-top">
            <div>
              <h2>{tab === 'add' ? 'Scegli i posti' : 'Piantina della sala'}</h2>
              <p>{live && <strong>{free === 1 ? '1 posto libero' : free + ' posti liberi'}</strong>}{tab !== 'add' && <span>{live && ' · '}Seleziona un posto per gestirlo.</span>}</p>
            </div>
            <div className="bo-nav" role="group" aria-label="Modalità piantina">
              <button type="button" aria-pressed={!rowMode} onClick={() => setRowMode(false)}>Sala</button>
              <button type="button" aria-pressed={rowMode} onClick={() => setRowMode(true)}>Per fila</button>
            </div>
          </div>
          {rowMode ? <RowPicker map={map} mapData={mapData} isUnavailable={isUnavailable}
              adding={tab === 'add'} selected={bookingSeats} choose={chooseSeat} live={live} /> :
            <AuditoriumSeatMap admin map={map} reservedSeats={mapData.reserved}
              selectedSeats={tab === 'add' ? bookingSeats.filter(seat => !isUnavailable(seat)) : []}
              subscriberSeats={mapData.subscribers} lockedSeats={mapData.locked} adminSeatStates={mapData.states}
              onToggle={chooseSeat} />}
          {tab === 'add' && <div className="bo-selection">
            <div>
              <div className="bo-selection-head">
                <strong aria-live="polite">{!bookingSeats.length ? 'Nessun posto selezionato' : bookingSeats.length === 1 ? '1 posto' : bookingSeats.length + ' posti'}</strong>
                {!!bookingSeats.length && <button type="button" onClick={clearSeats}>Deseleziona tutti</button>}
              </div>
              {bookingSeats.length > 0 && <div className="bo-selected-seats">
                {bookingSeats.map(seat => <button key={seat} type="button" data-conflict={isUnavailable(seat)}
                  aria-label={'Togli il posto ' + seatName(seat)} onClick={() => setBookingSeats(current => current.filter(value => value !== seat))}>
                  {seatName(seat)} <X size={14} aria-hidden="true" />
                </button>)}
              </div>}
              {conflicts.length > 0 && <p className="bo-error" role="status">Rimuovi i posti che nel frattempo sono stati occupati.</p>}
            </div>
            <button type="button" className="bo-primary" disabled={!live || !bookingSeats.length || conflicts.length > 0}
              onClick={() => setBookingOpen(true)}>Dati spettatore <ArrowRight size={17} /></button>
          </div>}
        </section>}
    </section>
    <BookingDrawer key={bookingSeats.length ? 'editing' : 'empty'} show={show} seats={bookingSeats} conflicts={conflicts} live={live}
      open={bookingOpen} onClose={() => setBookingOpen(false)} onSave={saveBooking} />
    {activeSeat && <SeatDialog seat={activeSeat} ticket={active} state={mapData.states[activeSeat]}
      locked={mapData.locked.has(activeSeat)} reserved={mapData.reserved.has(activeSeat) || mapData.subscribers.has(activeSeat)} live={live}
      feedback={feedback} busy={pending[activeSeat]} confirm={confirm} close={() => setActiveSeat(null)} />}
    {!activeSeat && feedback.text && <div className="bo-feedback" data-error={feedback.error} role={feedback.error ? 'alert' : 'status'}>
      {feedback.error ? <CircleAlert size={20} /> : <Check size={20} />}
      <span>{feedback.text}</span>
      <button type="button" aria-label="Chiudi avviso" onClick={() => setFeedback(emptyError())}><X size={16} /></button>
    </div>}
  </>;
}

function RowPicker({ map, mapData, adding, selected, isUnavailable, choose, live }) {
  const { rows, layout } = getSeatPlan(map);
  const [index, setIndex] = useState(0);
  const row = rows[index];
  const count = seats => seats.filter(seat => !isUnavailable(seat.id)).length;
  return <section className="bo-rows" aria-label="Scelta per fila">
    <div className="bo-row-nav">
      <button className="bo-icon" disabled={!index} aria-label="Fila precedente" onClick={() => setIndex(index-1)}><ChevronLeft/></button>
      <select aria-label="Scegli fila" value={index} onChange={event => setIndex(Number(event.target.value))}>
        {rows.map(({label,seats},i) => <option key={label} value={i}>
          Fila {label}{live ? ' · ' + count(seats) + ' liberi' : ''}
        </option>)}
      </select>
      <button className="bo-icon" disabled={index === rows.length-1} aria-label="Fila successiva" onClick={() => setIndex(index+1)}><ChevronRight/></button>
    </div>
    <div className="bo-row-seats">
      {layout.sectors.map(sector => <div key={sector.id}>
        <h3>{sector.label}</h3>
        <div className="bo-seat-grid">
          {row.seats.filter(s => s.column >= sector.start && s.column < sector.end).map(({id,accessible}) => {
            const occupied = isUnavailable(id);
            const state = occupied ? mapData.states[id] === 'blocked' ? 'Bloccato' :
              mapData.locked.has(id) ? 'In pagamento' : 'Occupato' : 'Libero';
            const picked = adding && selected.includes(id);
            return <button key={id} type="button" aria-pressed={picked} data-unavailable={occupied} disabled={adding && occupied && !picked}
              aria-label={seatName(id) + ' · ' + (picked ? 'Selezionato' : state)}
              title={state} onClick={() => choose(id)}>
              {accessible && <Accessibility size={16}/>}{seatName(id)}{picked && <Check size={14}/>}
            </button>;
          })}
        </div>
      </div>)}
    </div>
    <div className="bo-row-key">
      <span>Libero</span><span>Non disponibile</span><span>Selezionato</span>
    </div>
    {row.seats.some(s => s.accessible) && <p className="bo-access-note">I posti PMR sono riservati alle persone con disabilità.</p>}
  </section>;
}

function TicketCard({ ticket, live, busy, confirm, inspect }) {
  const [status, caption] = stateOf(ticket);
  const unpaid = status === 'unpaid';
  const collected = ticket.collected === true;
  const action = unpaid ? collected ? 'pay' : 'both' : collected ? null : 'collect';
  const label = {pay:'Incassa', both:'Incassa e consegna', collect:'Consegna'}[action];
  const price = (unpaid || status === 'boxoffice') && Number.isSafeInteger(ticket.amountCents) ?
    euro.format(ticket.amountCents/100) : '';
  return <article className="bo-ticket">
    <button className="bo-identity" type="button" aria-haspopup="dialog" onClick={inspect}
      aria-label={'Gestisci ' + ticket.person + ', posto ' + ticket.seatName}>
      <span className="bo-seat">{ticket.seatName}</span>
      <strong>{ticket.person || 'Spettatore'}</strong>
    </button>
    <span className="bo-payment" data-state={status}>{caption}{price && <b>{price}</b>}</span>
    <span className="bo-pickup" data-done={collected}>
      {collected ? <Check size={15}/> : <Ticket size={15}/>}{collected ? 'Ritirato' : 'Da ritirare'}
    </span>
    <div className="bo-ticket-actions">
      {action && <button className="bo-action" type="button" aria-label={`${label}, posto ${ticket.seatName}`} data-action={action} disabled={!live || !!busy}
        onClick={() => confirm(ticket,action)}>{busy ? 'Salvataggio…' : label}</button>}
      <button type="button" className="bo-icon" aria-haspopup="dialog" aria-label={'Dettagli posto ' + ticket.seatName} onClick={inspect}>
        <ChevronRight size={20}/>
      </button>
    </div>
  </article>;
}

function TicketDetails({ ticket, live, busy, confirm }) {
  const [status, caption] = stateOf(ticket);
  const [undo, setUndo] = useState(null);
  const paid = status === 'boxoffice';
  const cash = paid || status === 'unpaid';
  const disabled = !live || !!busy;
  function change(action) {
    setUndo(null);
    confirm(ticket,action);
  }
  return <div className="bo-details">
    <h3>{ticket.person || 'Spettatore'}</h3>
    {cash && Number.isSafeInteger(ticket.amountCents) && <strong>{euro.format(ticket.amountCents/100)}</strong>}
    <div className="bo-detail-line">
      <span><CreditCard size={19}/>{caption}</span>
      {cash && <button type="button" className="bo-quiet" disabled={disabled}
        onClick={() => paid ? setUndo('unpay') : change('pay')}>{paid ? 'Annulla pagamento' : 'Incassa'}</button>}
    </div>
    <div className="bo-detail-line">
      <span><Ticket size={19}/>{ticket.collected ? 'Ritirato' : 'Da ritirare'}</span>
      <button type="button" className="bo-quiet" disabled={disabled}
        onClick={() => ticket.collected ? setUndo('uncollect') : change('collect')}>{ticket.collected ? 'Annulla ritiro' : 'Consegna'}</button>
    </div>
    {undo && <div className="bo-undo">
      <p>{undo === 'unpay' ? 'Annullare il pagamento' : 'Annullare il ritiro'} per il posto {ticket.seatName}?</p>
      <button className="bo-quiet" onClick={() => setUndo(null)}>Indietro</button>
      <button className="bo-primary" disabled={disabled} onClick={() => change(undo)}>Conferma</button>
    </div>}
    {!paid && cash && !ticket.collected && <button className="bo-primary" disabled={disabled} onClick={() => change('both')}>Incassa e consegna</button>}
    {!live && <p className="bo-error" role="status">Attendi la riconnessione per modificare il biglietto.</p>}
  </div>;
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
    {ticket ? <TicketDetails key={ticket.id + ticket.status + ticket.collected} {...{ ticket, live, busy, confirm }} /> : <p>{description}</p>}
    {feedback.text && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'bo-error' : 'bo-confirmed'}>{feedback.text}</p>}
  </dialog>;
}

export default function BoxOffice() {
  const access = useAccess();
  return access.status === 'allowed' ? <Dashboard key={access.user.uid} /> : <Login status={access.status} />;
}
