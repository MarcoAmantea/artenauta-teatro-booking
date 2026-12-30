import { isStaffPreview } from '../lib/staffPreview';
import { isAuditorium } from '../lib/venues.mjs';
import { configured } from '../lib/firebase';
import { publicUrl } from '../lib/brand.mjs';
import { watchRows, invoke } from '../lib/backend';
import { AlertTriangle, ArrowLeft, ArrowRight, MessageCircle, Sparkles, Armchair, X, CalendarDays, MapPin } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SeatMap from '../components/SeatMap';
import { chooseBestSeats } from '../lib/bestSeats.mjs';
import { flattenSeats, getSeatMapForShow, getSeatMapKey, hasOfficialSeatMap, isAccessibleSeat } from '../lib/seatMaps';
import Seo from '../components/Seo';
import { programmeLink } from '../lib/showProgrammeLink';
import bookingPolicy from '../../functions/booking-policy.json';
import MusicControl from '../components/Soundtrack';
import SeatTariffPicker from '../components/SeatTariffPicker';
import {bookingBaseTotal, hasReductions, minimumPrice, reductionTopUp, selectedTariffs} from '../lib/tariffs';

function revealSection(section) {
  if (!section) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'start' });
}

function normalizeSeatToken(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

function getShowTime(value) {
  if (!value) return 0;
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatDateTimeLabel(value) {
  const time = getShowTime(value);
  if (!time) return 'Data non disponibile';
  return new Date(time).toLocaleString('it-IT', {
    timeZone:'Europe/Rome', weekday: 'long',
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMoney(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '12,00 €';
  return `${number.toFixed(2).replace('.', ',')} €`;
}

function normalizePhoneForWhatsApp(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('39') ? digits : `39${digits}`;
}

function getWhatsAppLink(show) {
  const rawNumber =
    show?.whatsappNumber ||
    show?.telefonoWhatsapp ||
    show?.whatsapp ||
    show?.phone ||
    show?.telefono ||
    '';

  const phone = normalizePhoneForWhatsApp(rawNumber);
  if (!phone) return '';

  const text = encodeURIComponent(
    `Ciao, vorrei prenotare via WhatsApp per lo spettacolo ${show?.titolo || ''} con pagamento al botteghino.`
  );

  return `https://wa.me/${phone}?text=${text}`;
}

export default function PublicBookingPage({ soundtrack }) {
  const [shows, setShows] = useState([]);
  const [showsLoading, setShowsLoading] = useState(true);
  const [showsError, setShowsError] = useState(false);
  const [searchParams] = useSearchParams();
  const [selectedShowId, setSelectedShowId] = useState('');
  const [availability, setAvailability] = useState({ reservedSeats: [], lockedSeats: [], subscriberSeats: [], onlineBookingLimit: null, onlineBookingRemaining: null, onlineBookingClosed: false, onlinePaidBookingsCount: 0 });
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [tariffs, setTariffs] = useState({});
  const [selectionMode, setSelectionMode] = useState('');
  const [seatCount, setSeatCount] = useState(1);
  const [availabilityReady, setAvailabilityReady] = useState(false);
  const [availabilityError, setAvailabilityError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [paymentPreference, setPaymentMethod] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
  });
  const formSectionRef = useRef(null);
  const choiceRef = useRef(null);
  const checkoutAttempt = useRef(null);

  useEffect(() => {
    if (selectionMode) revealSection(choiceRef.current);
  }, [selectionMode]);

  useEffect(() => {
    setShowsLoading(true);
    setShowsError(false);
    const id = searchParams.get('show');
    if (!id || id.includes('/')) {
      setShows([]);
      setSelectedShowId('');
      setShowsLoading(false);
      return;
    }
    return watchRows('spettacoli', rows => {
      const visible = rows.filter(show => show.attivo !== false);
      setShows(visible);
      setSelectedShowId(visible.length ? id : '');
      setShowsLoading(false);
    }, () => { setShowsLoading(false); setShowsError(true); }, {id});
  }, [searchParams]);

  useEffect(() => {
    setAvailabilityReady(false);
    setAvailabilityError(false);
    setAvailability({ reservedSeats: [], lockedSeats: [], subscriberSeats: [], onlineBookingLimit: null, onlineBookingRemaining: null, onlineBookingClosed: false, onlinePaidBookingsCount: 0 });
    if (!selectedShowId) {
      return undefined;
    }

    const unsub = watchRows('showAvailability', (rows) => {
      setAvailabilityReady(true);
      setAvailabilityError(false);
      if (!rows.length) {
        return;
      }

      const data = rows[0];
      setAvailability({
        reservedSeats: Array.isArray(data.reservedSeats) ? data.reservedSeats.map(String) : [],
        subscriberSeats: Array.isArray(data.subscriberSeats) ? data.subscriberSeats.map(String) : [],
        lockedSeats: Array.isArray(data.lockedSeats) ? data.lockedSeats.map(String) : [],
        onlineBookingLimit: data.onlineBookingLimit != null && Number.isFinite(Number(data.onlineBookingLimit)) ? Number(data.onlineBookingLimit) : null,
        onlineBookingRemaining: data.onlineBookingRemaining != null && Number.isFinite(Number(data.onlineBookingRemaining)) ? Number(data.onlineBookingRemaining) : null,
        onlineBookingClosed: Boolean(data.onlineBookingClosed),
        onlinePaidBookingsCount: Number(data.onlinePaidBookingsCount || 0),
      });
    }, () => { setAvailabilityError(true); setAvailabilityReady(false); }, { id: selectedShowId });

    return () => {
      unsub();
    };
  }, [selectedShowId]);


  const selectedShow = useMemo(() => shows.find((item) => item.id === selectedShowId) || null, [shows, selectedShowId]);
  const seatMapKey = getSeatMapKey(selectedShow);
  const seatMap = useMemo(
    () => getSeatMapForShow(selectedShow),
    [selectedShow, selectedShowId]
  );

  const allSeats = useMemo(() => flattenSeats(seatMap).map((seat) => normalizeSeatToken(seat)), [seatMap]);
  const reservedSeats = useMemo(() => new Set(availability.reservedSeats.map(normalizeSeatToken)), [availability]);
  const subscriberSeats = useMemo(() => new Set(availability.subscriberSeats), [availability.subscriberSeats]);
  const lockedSeats = useMemo(() => new Set(availability.lockedSeats.map(normalizeSeatToken)), [availability]);
  const startAt = getShowTime(selectedShow?.data);
  const [,refreshClock]=useState(0);
  useEffect(()=>{
    // Re-render when the sale ends even if no availability document changes.
    if(!startAt || startAt<=Date.now()) return;
    let timer;
    function schedule(){
      clearTimeout(timer);
      const left=startAt-Date.now();
      if(left<=0) refreshClock(n=>n+1);
      else timer=setTimeout(schedule,Math.min(left,2147483647));
    }
    schedule();
    window.addEventListener('focus',schedule);
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',schedule);};
  },[startAt]);
  const started=!!selectedShow && startAt<=Date.now();
  const bookingClosed = Boolean(!hasOfficialSeatMap(selectedShow) || selectedShow?.prenotazioniChiuse || selectedShow?.attivo === false || started);
  const onlineLimitReached = availability.onlineBookingRemaining === 0 || (availability.onlineBookingClosed && !selectedShow?.prenotazioniChiuse);
  const onlineSelectionExceedsLimit = onlineLimitReached || (availability.onlineBookingRemaining !== null && selectedSeats.length > availability.onlineBookingRemaining);
  const onlineUnavailable = availabilityReady && !availabilityError && !bookingClosed && onlineSelectionExceedsLimit;
  const cashAllowed = selectedShow?.modalitaCassa !== 'solo-online';
  const cashOnly = selectedShow?.modalitaCassa === 'solo-cassa';
  const paymentMethod = cashOnly ? 'cash' : cashAllowed ? (onlineUnavailable ? 'cash' : paymentPreference) : 'online';
  const paymentBlocked = paymentMethod === 'online' && onlineSelectionExceedsLimit;
  const effectiveSelectedSeats = useMemo(() => selectedSeats.map(normalizeSeatToken), [selectedSeats]);
  const reductions = hasReductions(selectedShow);
  const ticketChoices = selectedTariffs(selectedShow,effectiveSelectedSeats,tariffs);
  const topUpCents = reductionTopUp(selectedShow,ticketChoices);
  const ticketTotalCents = bookingBaseTotal(selectedShow,effectiveSelectedSeats,ticketChoices);
  const onlineFeeCents = bookingPolicy.onlineFeePerSeatCents * effectiveSelectedSeats.length;
  const onlineTotalCents = ticketTotalCents + onlineFeeCents;
  const payingOnline=paymentMethod==='online' && !paymentBlocked;
  const totalLabel=payingOnline?'Totale online':paymentMethod==='cash'?'Totale in cassa':'Totale biglietti';
  const displayTotal=formatMoney((payingOnline?onlineTotalCents:ticketTotalCents)/100);
  const whatsappLink = useMemo(() => selectedShow?.prenotazioniChiuse ? null : getWhatsAppLink(selectedShow), [selectedShow]);
  const venueName = isAuditorium(selectedShow) ? 'Teatro Comunale Diana' : selectedShow?.luogo || 'Teatro Comunale Diana';
  const seoTitle = selectedShow?.titolo
    ? `${selectedShow.titolo} - Biglietti | ${venueName}`
    : 'Prenotazione Biglietti | Teatro Comunale Diana';
  const seoDescription = selectedShow?.titolo
    ? `Prenota online i biglietti per ${selectedShow.titolo} presso ${venueName}. Spettacolo della compagnia teatrale Artenauta Teatro.`
    : 'Scegli lo spettacolo, seleziona i posti e prenota online i biglietti del Teatro Comunale Diana.';
  const seoUrl = selectedShowId
    ? publicUrl("/prenota?show="+encodeURIComponent(selectedShowId))
    : publicUrl('/prenota');

  const mobileSelectionLabel = useMemo(() => {
    const count = effectiveSelectedSeats.length;
    if (!count) return 'Nessun posto';
    return count === 1 ? '1 posto' : `${count} posti`;
  }, [effectiveSelectedSeats]);

  const scrollToFormSection = useCallback(() => {
    revealSection(formSectionRef.current);
    formSectionRef.current?.focus({preventScroll:true});
  }, []);

  const unavailableSeats = useMemo(() => new Set([...reservedSeats, ...lockedSeats]), [reservedSeats, lockedSeats]);
  const bestChoice = useMemo(() => chooseBestSeats(seatMap, seatCount, unavailableSeats), [seatMap, seatCount, unavailableSeats]);
  const freeCount = allSeats.filter(id => !unavailableSeats.has(id)).length;
  const maxSeats = freeCount;
  const maxRecommendedSeats = allSeats.filter(id => !isAccessibleSeat(id) && !unavailableSeats.has(id)).length;
  useEffect(() => { setSelectedSeats([]); checkoutAttempt.current = null; }, [seatMapKey]);
  useEffect(() => {
    setSelectedSeats([]);
    setTariffs({});
    setPaymentMethod('');
    setSelectionMode('');
    setSeatCount(1);
    setMessage('');
    if (bookingClosed) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [selectedShowId, bookingClosed]);
  useEffect(() => {
    if (selectionMode === 'best') {
      setSelectedSeats(availabilityReady && !bookingClosed && seatCount <= maxRecommendedSeats ? bestChoice.seats : []);
    } else {
      setSelectedSeats(previous => {
        const valid = previous.filter(id => allSeats.includes(id) && !unavailableSeats.has(id));
        return valid.length === previous.length ? previous : valid;
      });
    }
  }, [selectionMode, availabilityReady, bookingClosed, seatCount, maxRecommendedSeats, bestChoice, unavailableSeats, allSeats]);

  const toggleSeat = (seat) => {
    const seatId = normalizeSeatToken(seat);

    if (!availabilityReady || bookingClosed) return;
    if (reservedSeats.has(seatId)) {
      setMessage(`Il posto ${seatId} è già prenotato.`);
      return;
    }

    if (lockedSeats.has(seatId)) {
      setMessage(`Il posto ${seatId} è in pagamento da un altro utente.`);
      return;
    }

    if (!allSeats.includes(seatId)) {
      setMessage(`Il posto ${seatId} non esiste nella piantina.`);
      return;
    }
    if (!selectedSeats.includes(seatId) && selectedSeats.length >= maxSeats) {
      setMessage('Hai raggiunto il numero di posti disponibili online.');
      return;
    }

    setMessage('');
    setSelectedSeats((prev) =>
      prev.includes(seatId) ? prev.filter((item) => item !== seatId) : [...prev, seatId]
    );
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const sessionId = params.get('session_id');

    if (sessionId) {
      navigate(`/success?session_id=${encodeURIComponent(sessionId)}`, { replace: true });
    }
  }, [location, navigate]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!configured) return;
    if (loading) return;
    setMessage('');

    if (!selectedShow) {
      setMessage('Spettacolo non trovato.');
      return;
    }

    if (bookingClosed) {
      setMessage('Le prenotazioni per questo spettacolo sono chiuse.');
      return;
    }

   if (!form.firstName || !form.lastName || !form.email || !form.phone || effectiveSelectedSeats.length === 0) {
  setMessage('Compila nome, cognome, email, telefono e scegli almeno un posto.');
  return;
}

    if (!availabilityReady || availabilityError || effectiveSelectedSeats.some(id => unavailableSeats.has(id)) || effectiveSelectedSeats.length > maxSeats) {
      setMessage('La disponibilità è cambiata. Controlla i posti prima di proseguire.');
      return;
    }

    if (!paymentMethod) {
      setMessage('Scegli come preferisci pagare.');
      return;
    }
    if (paymentBlocked) {
      setMessage(cashAllowed ? 'Il limite per il pagamento online è stato raggiunto. Puoi prenotare e pagare in cassa.' : 'I posti acquistabili online non bastano per questa selezione.');
      return;
    }
    setLoading(true);

    try {
      const fingerprint = JSON.stringify([paymentMethod, selectedShow.id, seatMapKey, effectiveSelectedSeats, ticketChoices, form]);
      if (checkoutAttempt.current?.fingerprint !== fingerprint) checkoutAttempt.current = { fingerprint, requestId: crypto.randomUUID() };
      if (isStaffPreview()) throw new Error("Le prenotazioni sono disattivate per questa sessione.");
      const response = await invoke(paymentMethod === 'cash' ? 'reserve-cash' : 'create-checkout', {
        requestId: checkoutAttempt.current.requestId,
        showId: selectedShow.id,
        seatMapKey,
        showTitle: selectedShow.titolo,
        showDateTime: formatDateTimeLabel(selectedShow.data),
        seats: effectiveSelectedSeats,
        ticketChoices,
        expectedReducedTopUpCents: topUpCents,
        expectedTotalCents: paymentMethod === 'online' ? onlineTotalCents : ticketTotalCents,
        customer: form,
      });

      if (paymentMethod === 'cash') {
        if (response?.status !== 'confirmed' || !response.bookingId) throw new Error('Conferma non ricevuta. Riprova senza cambiare i dati.');
        navigate('/success?cash_booking=' + encodeURIComponent(response.bookingId), {replace:true});
        return;
      }
      if (!response?.url) throw new Error('URL checkout non ricevuta');
      window.location.href = response.url;
    } catch (error) {
      console.error("Prenotazione non riuscita", error?.code);
      setMessage(error?.message || 'Operazione non riuscita. Controlla la connessione e riprova.');
    } finally {
      setLoading(false);
    }
  };

  if (showsLoading) return <div className="booking-page sa-booking-loading" role="status">Caricamento della sala…</div>;
  if (showsError) return <div className="booking-page sa-booking-loading" role="alert"><p>La sala non è disponibile. Riprova.</p><button type="button" onClick={() => window.location.reload()}>Riprova</button></div>;

  if (!selectedShow) {
  return (
    <>
      <Seo
        title="Prenotazione Biglietti | Teatro Comunale Diana"
        description="Scegli lo spettacolo, seleziona i posti e prenota online i biglietti del Teatro Comunale Diana per gli eventi della compagnia teatrale Artenauta Teatro."
        url={publicUrl("/prenota")}
      />
    <div className="mx-auto flex min-h-[78vh] w-full max-w-5xl items-center justify-center overflow-x-hidden px-4 pb-8 pt-3 sm:px-6">
      <section className="relative w-full overflow-hidden rounded-[32px] border border-red-100 bg-[radial-gradient(circle_at_top,_rgba(220,38,38,0.16),_transparent_52%),linear-gradient(180deg,_#ffffff_0%,_#fff7f7_100%)] px-5 py-8 shadow-[0_25px_70px_-35px_rgba(220,38,38,0.42)] sm:px-8 sm:py-10">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-10 top-8 h-28 w-28 rounded-full bg-red-200/50 blur-3xl" />
          <div className="absolute -right-12 bottom-8 h-32 w-32 rounded-full bg-rose-200/50 blur-3xl" />
          <div className="absolute left-1/2 top-0 h-40 w-40 -translate-x-1/2 rounded-full bg-red-100/50 blur-3xl" />
        </div>

        <div className="relative mx-auto flex max-w-md flex-col items-center text-center">
          <button
            type="button"
            onClick={() => navigate('/home')}
            className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/90 px-4 py-2 text-[11px] font-black uppercase tracking-[0.16em] text-neutral-700 shadow-[0_10px_30px_-20px_rgba(0,0,0,0.35)] backdrop-blur transition hover:border-red-200 hover:text-red-600 active:scale-[0.98]"
          >
            <ArrowLeft className="h-4 w-4" />
            Torna alla home
          </button>

          <div className="relative">
            <div className="absolute inset-[-14px] rounded-full bg-[conic-gradient(from_180deg_at_50%_50%,rgba(220,38,38,0.22),rgba(255,255,255,0.9),rgba(220,38,38,0.22))] blur-md" />
            <div className="relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-full border border-white/80 bg-white shadow-[0_18px_45px_-22px_rgba(0,0,0,0.35)] sm:h-32 sm:w-32">
              <div className="absolute inset-0 bg-[radial-gradient(circle,rgba(220,38,38,0.10),transparent_70%)]" />
              <img
                src="/logo-compagnia.png"
                alt="Logo compagnia"
                className="relative z-10 h-full w-full object-cover scale-[1.04]"
                loading="lazy"
              />
            </div>
          </div>

          <span className="mx-auto mt-6 block h-px w-24 bg-gradient-to-r from-transparent via-red-300 to-transparent" />

          <h1 className="mt-6 text-[1.85rem] font-black uppercase leading-[0.95] tracking-[0.08em] text-neutral-950 sm:text-[2.5rem]">
            Scegli prima
            <br />
            il tuo spettacolo
          </h1>

          <p className="mt-4 max-w-[320px] text-sm leading-6 text-neutral-600 sm:text-[15px]">
            Questa pagina si attiva dopo la selezione di uno spettacolo dal cartellone.
            Entra nella home e apri l’evento che vuoi prenotare.
          </p>

          <button
            type="button"
            onClick={() => navigate('/home')}
            className="mt-7 inline-flex w-full max-w-[280px] items-center justify-center gap-2 rounded-full bg-red-600 px-5 py-3.5 text-sm font-black uppercase tracking-[0.14em] text-white shadow-[0_18px_35px_-18px_rgba(220,38,38,0.7)] transition hover:bg-red-700 active:scale-[0.99]"
          >
            Vai al cartellone
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
    </>
  );
}

  return (
    <>
      <Seo
        title={seoTitle}
        description={seoDescription}
        url={seoUrl}
        jsonLd={{
          "@context": "https://schema.org",
          "@type": "EventReservation",
          reservationFor: selectedShow?.titolo || 'Spettacolo Teatro Comunale Diana',
          provider: {
            "@type": "PerformingArtsTheater",
            name: venueName
          }
        }}
      />
    <div className="booking-page mx-auto w-full max-w-5xl px-3 pt-2 sm:px-4 sm:pb-8 lg:px-5">
      <section className="booking-layout py-1 sm:py-2">
        <header className="booking-hero sa-booking-heading">
          <div className="sa-booking-topline"><span>{bookingClosed ? 'Spettacolo' : 'Scegli i posti'}</span><div className="ar-booking-actions"><div className="ar-booking-music"><MusicControl soundtrack={soundtrack} /></div><button type="button" onClick={() => navigate('/home')} aria-label="Chiudi prenotazione"><X size={21} /></button></div></div>
          <h1>{selectedShow.titolo}</h1>
          <p className="sa-booking-venue"><MapPin size={16} aria-hidden="true" />{isAuditorium(selectedShow) ? 'Teatro Comunale Diana' : selectedShow.luogo || 'Teatro Comunale Diana'}</p>
          <div className="sa-booking-session"><strong><CalendarDays size={16} aria-hidden="true" />{formatDateTimeLabel(selectedShow.data)}</strong><button type="button" onClick={() => {
            // The home page resolves the category from the full programme.
            navigate('/home?repliche=' + encodeURIComponent(selectedShow.id));
          }}>Cambia data</button></div>
          {programmeLink(selectedShow.id) && <a className="sa-booking-programme" href={programmeLink(selectedShow.id)} target="_blank" rel="noopener">Programma di sala <span aria-hidden="true">↗</span></a>}
          <p className="sa-booking-price">{reductions && 'Da '}{formatMoney(minimumPrice(selectedShow) / 100)} a posto{cashOnly && ' · Pagamento solo in cassa'}</p>
        </header>
        {bookingClosed ? (
          <div className="mb-4 rounded-[22px] border border-amber-200 bg-amber-50 px-4 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-700" role="status">{!started && selectedShow.prenotazioniChiuse ? 'Prenotazioni temporaneamente sospese' : 'Prenotazioni online chiuse'}</div>
                <p className="mt-1 text-sm font-semibold text-amber-900">{started?'Lo spettacolo è iniziato. Per assistenza rivolgiti al botteghino.':selectedShow.prenotazioniChiuse ? 'Riprova più tardi o scegli un’altra data.' : cashAllowed && whatsappLink ? 'Prenotazione disponibile su WhatsApp con pagamento al botteghino.' : 'Per informazioni sulla disponibilità contatta il teatro.'}</p>
              </div>

              {!started && cashAllowed && whatsappLink ? (
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald-500 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-600"
                >
                  <MessageCircle className="h-4 w-4" />
                  Prenota via WhatsApp
                </a>
              ) : null}
            </div>
          </div>
        ) : <>
        <section ref={choiceRef} className="sa-seat-choice" aria-labelledby="seat-choice-title">
          <h2 id="seat-choice-title">Come vuoi scegliere i posti?</h2>
          <div className="sa-choice-options" role="group" aria-label="Modalità di scelta dei posti">
            <button type="button" aria-pressed={selectionMode === 'best'} onClick={() => {setSelectionMode('best'); setMessage('');}}><Sparkles size={22} /><span><strong>Posti migliori</strong><small>Li scegliamo noi per te</small></span></button>
            <button type="button" aria-pressed={selectionMode === 'map'} onClick={() => {setSelectionMode('map'); setMessage('');}}><Armchair size={23} aria-hidden="true" /><span><strong>Scelta in pianta</strong><small>Scegli dove sederti</small></span></button>
          </div>
          {selectionMode && !availabilityReady && <p role="status">{availabilityError ? 'Non riusciamo a verificare i posti. Riprova.' : 'Verifica dei posti disponibili…'}{availabilityError && <button type="button" className="sa-other-dates" onClick={() => window.location.reload()}>Riprova</button>}</p>}
          {selectionMode === 'best' && <div className="sa-best-panel">
            <label htmlFor="best-seat-count">Quanti posti vuoi?</label>
            <div className="sa-quantity">
              <button type="button" aria-label="Un posto in meno" disabled={seatCount <= 1 || bookingClosed || !availabilityReady} onClick={() => setSeatCount(n => n-1)}>−</button>
              <select id="best-seat-count" value={seatCount} disabled={bookingClosed || !availabilityReady || maxRecommendedSeats === 0} onChange={e => setSeatCount(Number(e.target.value))}>{Array.from({length:Math.max(maxRecommendedSeats,seatCount,1)},(_,i)=>i+1).map(n=><option key={n} value={n} disabled={n > maxRecommendedSeats}>{n} {n === 1 ? 'posto' : 'posti'}</option>)}</select>
              <button type="button" aria-label="Un posto in più" disabled={seatCount >= maxRecommendedSeats || bookingClosed || !availabilityReady} onClick={() => setSeatCount(n => n+1)}>+</button>
            </div>
            <p>Scegliamo prima le poltrone migliori e cerchiamo posti vicini.</p>
            {availabilityReady && !bookingClosed && <div className={'sa-best-result ' + (!bestChoice.adjacent ? 'is-split' : '')} role="status">
              {bestChoice.insufficient || seatCount > maxRecommendedSeats ? 'Riduci il numero di posti o controlla la disponibilità sulla piantina.' : <>
                <strong>{seatCount === 1 ? 'Il tuo posto' : bestChoice.adjacent ? 'I vostri posti, vicini' : 'I migliori posti disponibili'}</strong>
                <div className="sa-best-seats">{bestChoice.seats.map(id=><span key={id}>{id.startsWith('S-') ? 'Sedia ' + id : 'Posto ' + id}</span>)}</div>
                {!bestChoice.adjacent && <p><AlertTriangle size={18} /> Alcuni posti non sono vicini tra loro. Puoi ridurre il numero o scegliere dalla piantina.</p>}
              </>}
            </div>}
            <button type="button" className="sa-other-dates" onClick={() => setSelectionMode('map')}>Controlla o modifica in pianta <ArrowRight size={16} /></button>
          </div>}
        </section>
        {selectionMode === 'map' && <div className="booking-map-panel mb-4">
          <div className="-mx-2 overflow-x-hidden sm:mx-0">
            <SeatMap
              key={seatMapKey}
              map={seatMap}
              selectedSeats={effectiveSelectedSeats}
              reservedSeats={reservedSeats}
              subscriberSeats={hasOfficialSeatMap(selectedShow) ? subscriberSeats : new Set()}
              lockedSeats={hasOfficialSeatMap(selectedShow) ? lockedSeats : new Set()}
              onToggle={bookingClosed || !availabilityReady ? () => null : toggleSeat}
            />
          </div>
        </div>}

        <div hidden={selectionMode !== 'map'} className="sa-mobile-selected" aria-live="polite"><span>{effectiveSelectedSeats.length ? 'I tuoi posti' : 'Seleziona un posto sulla mappa'}</span>{effectiveSelectedSeats.map(seat => <button type="button" key={seat} onClick={() => toggleSeat(seat)} aria-label={`Rimuovi posto ${seat}`}>{seat} ×</button>)}</div>
        <section hidden={!selectionMode} ref={formSectionRef} tabIndex={-1} aria-label="I tuoi dati" className="booking-form mt-3 rounded-[22px] border border-neutral-200 bg-neutral-50 p-3 sm:p-4">
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-black text-black sm:text-xl">I tuoi dati</h2>
              <p className="mt-1 text-sm text-neutral-600">Inserisci i recapiti per ricevere la conferma.</p>
            </div>
            <div className="rounded-full bg-white px-3 py-2 text-sm font-black text-black shadow-sm">
              {totalLabel} {displayTotal}
            </div>
          </div>

          <form className="space-y-3" onSubmit={handleSubmit}>
            {reductions && effectiveSelectedSeats.length > 0 ? (
              <SeatTariffPicker show={selectedShow} seats={effectiveSelectedSeats} choices={ticketChoices}
                disabled={loading}
                onChange={(seat, category) => setTariffs(current => ({...current, [seat]:category}))} />
            ) : <div className="sa-form-seats rounded-[16px] bg-white p-3">
              <div className="text-[11px] font-black uppercase tracking-[0.18em] text-neutral-500">Posti scelti</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {effectiveSelectedSeats.length ? (
                  effectiveSelectedSeats.map((seat) => (
                    <span
                      key={seat}
                      className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600"
                    >
                      {seat}
                    </span>
                  ))
                ) : (
                  <span className="text-sm text-neutral-500">Nessun posto selezionato</span>
                )}
              </div>
            </div>}
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              <InputField label="Nome" name="firstName" value={form.firstName} onChange={handleChange} />
              <InputField label="Cognome" name="lastName" value={form.lastName} onChange={handleChange} />
              <InputField label="Email" name="email" type="email" value={form.email} onChange={handleChange} />
              <InputField label="Telefono" name="phone" value={form.phone} onChange={handleChange} />
            </div>

            {cashOnly ? (
              <div className="sa-payment-methods">
                <strong>Prenota e paga in cassa</strong>
                <p>Puoi disdire fino a {bookingPolicy.cancellationNoticeHours} ore prima dello spettacolo.</p>
              </div>
            ) : <fieldset className="sa-payment-methods">
              <legend>{cashAllowed ? "Come preferisci pagare?" : "Pagamento online"}</legend>
              {cashAllowed && onlineUnavailable && <p className="sa-payment-notice" role="status">{onlineLimitReached ? "I posti acquistabili online sono terminati. Puoi ancora prenotare i posti liberi e pagare in cassa." : `Per il pagamento online ${availability.onlineBookingRemaining === 1 ? "resta 1 posto" : `restano ${availability.onlineBookingRemaining} posti`}. Per il tuo gruppo abbiamo selezionato il pagamento in cassa. Per pagare online, riduci il numero di posti.`}</p>}
              {cashAllowed && !(onlineUnavailable && onlineLimitReached) && <>
              <label className="sa-payment-option">
                <input type="radio" required name="paymentMethod" value="online" checked={paymentMethod === 'online'} onChange={() => {setPaymentMethod('online');setMessage('');}} disabled={loading || onlineUnavailable || !availabilityReady || bookingClosed} />
                <span><strong>{onlineUnavailable ? 'Pagamento online · posti insufficienti' : 'Paga ora online'}</strong></span>
              </label>
              </>}
              {cashAllowed && <label className="sa-payment-option">
                <input type="radio" required name="paymentMethod" value="cash" checked={paymentMethod === 'cash'} onChange={() => {setPaymentMethod('cash');setMessage('');}} disabled={loading || !availabilityReady || bookingClosed} />
                <span><strong>Prenota e paga in cassa</strong><small>Puoi disdire fino a {bookingPolicy.cancellationNoticeHours} ore prima dello spettacolo.</small></span>
              </label>}
              {paymentBlocked && <p className="sa-payment-notice" role="status">{cashAllowed
                ? 'Il limite dei posti acquistabili online non consente questa prenotazione. Riduci il numero di posti oppure scegli il pagamento in cassa.'
                : onlineLimitReached ? 'I posti acquistabili online sono terminati.' : 'Riduci la selezione ai posti ancora acquistabili online.'}</p>}
            </fieldset>}

            {paymentMethod === 'online' && !paymentBlocked && effectiveSelectedSeats.length > 0 && (
              <dl className="ar-online-totals" aria-label="Riepilogo del pagamento online" aria-live="polite">
                <div><dt>Biglietti</dt><dd>{formatMoney(ticketTotalCents / 100)}</dd></div>
                <div><dt>Supplemento online · {formatMoney(bookingPolicy.onlineFeePerSeatCents / 100)} a biglietto</dt>
                  <dd>{formatMoney(onlineFeeCents / 100)}</dd></div>
                <div><dt>Totale da pagare online</dt><dd>{formatMoney(onlineTotalCents / 100)}</dd></div>
              </dl>
            )}
            {paymentMethod === 'online' && <p className="sa-refund-note"><AlertTriangle size={18} aria-hidden="true" /><span>In caso di rinuncia non è previsto un rimborso automatico. Restano salvi i tuoi diritti di legge.</span></p>}

            {message ? (
              <div className="rounded-[18px] border border-red-200 bg-red-50 px-3 py-3 text-sm font-semibold text-red-700">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{message}</span>
                </div>
              </div>
            ) : null}

            {paymentMethod === 'cash' && <p className="ar-cash-email-note">
              Dopo la conferma riceverai via email il riepilogo dei posti. Pagherai {formatMoney(ticketTotalCents / 100)} al botteghino.
            </p>}
            <p className="ar-checkout-info">Prima di confermare leggi le <a href="/condizioni.html" target="_blank" rel="noopener">condizioni di prenotazione</a> e l’<a href="/privacy.html" target="_blank" rel="noopener">informativa privacy</a>. I link si aprono in una nuova scheda.</p>
            <button
              type="submit"
              disabled={isStaffPreview() || !configured || loading || bookingClosed || !paymentMethod || paymentBlocked || !availabilityReady || !effectiveSelectedSeats.length || effectiveSelectedSeats.length > maxSeats}
              className="inline-flex w-full items-center justify-center gap-2 rounded-[18px] bg-red-600 px-5 py-3 text-sm font-black uppercase tracking-[0.14em] text-white transition hover:bg-red-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isStaffPreview() ? 'Prenotazioni disattivate' : bookingClosed ? 'Prenotazioni chiuse' : loading ? (paymentMethod === 'cash' ? 'Prenotazione in corso…' : 'Apertura checkout…') : paymentMethod === 'cash' ? 'Conferma e ricevi l’email' : paymentMethod === 'online' ? 'Vai al pagamento' : 'Scegli come pagare'}
              <ArrowRight className="h-4 w-4" />
            </button>
            {!configured && <p className="text-sm opacity-80">La prenotazione è disponibile sul sito pubblicato.</p>}
            {paymentMethod === 'online' && <p className="mt-3 text-sm opacity-80">Hai 10 minuti per completare il pagamento. Se annulli o il tempo scade, i posti tornano disponibili dopo la verifica Stripe.</p>}
          </form>
        </section>

          <div className="booking-dock fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 shadow-[0_-12px_30px_rgba(0,0,0,0.10)] backdrop-blur">
            <div className="mx-auto w-full max-w-5xl">
              {selectionMode === 'best' && effectiveSelectedSeats.length > 1 && !bestChoice.adjacent && <p className="sa-dock-warning"><AlertTriangle size={16} aria-hidden="true" />Alcuni posti non sono vicini tra loro</p>}
              <div className="mb-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-[0.16em] text-neutral-500">{totalLabel}</div>
                  <div aria-live="polite" className="mt-1 text-sm font-black text-neutral-950">{mobileSelectionLabel} · {displayTotal}{effectiveSelectedSeats.length > 0 && <span className="block text-xs font-normal text-neutral-400">Posti: {effectiveSelectedSeats.join(", ")}</span>}</div>
                </div>
                <button
                  type="button"
                  disabled={!effectiveSelectedSeats.length || !availabilityReady || effectiveSelectedSeats.length > maxSeats} onClick={scrollToFormSection}
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-full bg-red-600 px-4 text-sm font-black text-white shadow-[0_10px_24px_-14px_rgba(220,38,38,0.85)] transition active:scale-[0.98]"
                >
                  Vai ai dati
                </button>
              </div>


            </div>
          </div>
        </>}
      </section>
    </div>
    </>
  );
}


function LegendText({ text }) {
  return <span className="inline-flex items-center rounded-full bg-neutral-100 px-3 py-1.5 font-semibold text-neutral-600">{text}</span>;
}

function InputField({ label, helper, ...props }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-black uppercase tracking-[0.16em] text-neutral-500">{label}</span>
      <input
        {...props}
        className="w-full rounded-[16px] border border-neutral-200 bg-white px-4 py-3 text-sm text-black outline-none transition focus:border-red-300 focus:ring-2 focus:ring-red-100"
      />
      {helper ? <span className="mt-1.5 block text-[11px] text-neutral-500">{helper}</span> : null}
    </label>
  );
}



