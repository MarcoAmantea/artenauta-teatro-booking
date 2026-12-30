import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronDown, Plus, CalendarDays, ChevronRight, Copy, CreditCard, Theater, Ticket, Users } from "lucide-react";
import {hasOfficialSeatMap} from "../lib/seatMaps";
import { priceToCents } from "../lib/showPrice.mjs";
import { saveShow } from "../lib/backend";
import AdminSeatMap from "./AdminSeatMap";
export { AdminShell, adminSections } from './AdminShell';
export const dateOf = (value) => value?.toDate?.() || new Date(value?.seconds ? value.seconds * 1e3 : value || NaN);
const money = (n) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
export function RevenueBreakdown({ summary, showTotal = false }) {
  return (
    <dl className="sa-revenue-breakdown" aria-label="Incasso per modalità di pagamento">
      <div>
        <dt>Online</dt>
        <dd>{money(summary.onlineEuro)}</dd>
      </div>
      <div>
        <dt>Al botteghino</dt>
        <dd>{money(summary.manualEuro)}</dd>
      </div>
      {showTotal && <div><dt>Incasso totale</dt><dd>{money(summary.totalEuro)}</dd></div>}
    </dl>
  );
}

export function TicketBreakdown({ summary }) {
  const totals = [
    ["website", "Prenotati dal sito", summary.onlineBookedSeats],
    ["online", "Pagati online", summary.onlineSeats],
    ["cash", "Pagati in cassa", summary.manualSeats],
    ["unpaid", "Da pagare", summary.unpaidSeats],
    ["credit", "Accrediti", summary.accreditiSeats],
    ["subscribers", "Abbonati", summary.subscriberSeats],
  ];

  return (
    <section className="sa-panel sa-ticket-counts" aria-label="Biglietti dello spettacolo">
      <h2>Biglietti dello spettacolo</h2>
      <dl>
        {totals.map(([key, label, count]) => (
          <div key={key} data-kind={key}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <p>Il totale dal sito include anche le prenotazioni con pagamento in cassa.</p>
    </section>
  );
}

function Trend({bookings}) {
  const reduced = useReducedMotion();
  const [days, setDays] = useState(7);
  const series = useMemo(() => Array.from({ length: days }, (_, i) => {
    const d = /* @__PURE__ */ new Date();
    d.setDate(d.getDate() - days + 1 + i);
    return { date: d, label: d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" }), value: bookings.filter((b) => dateOf(b.createdAt).toDateString() === d.toDateString()).reduce((s, b) => s + b.seats.length, 0) };
  }), [bookings, days]);
  const max = Math.max(1, ...series.map((p) => p.value)), coords = series.map((p, i) => `${20 + i * 560 / (days - 1)},${140 - p.value / max * 112}`).join(" ");
  return <section className="sa-panel sa-chart-panel"><div className="sa-panel-heading"><h2>Andamento</h2><select aria-label="Periodo del grafico" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>Ultimi 7 giorni</option><option value={30}>Ultimi 30 giorni</option></select></div><div className="sa-chart-total"><strong>{series.reduce((s, p) => s + p.value, 0)}</strong><span>posti prenotati nel periodo</span></div><svg className="sa-chart" viewBox="0 0 600 172" role="img" aria-label={`Posti prenotati giornalieri: ${series.map((p) => `${p.label}: ${p.value}`).join(", ")}`}><defs><linearGradient id="sa-chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff9d8c" stopOpacity=".3" /><stop offset="100%" stopColor="#ff9d8c" stopOpacity="0" /></linearGradient></defs>{[28, 65, 102, 140].map((y) => <line key={y} x1="20" y1={y} x2="580" y2={y} stroke="#ffffff0c" strokeDasharray="4 6" />)}<polygon points={`20,140 ${coords} 580,140`} fill="url(#sa-chart-fill)" /><motion.polyline initial={false} animate={{ points: coords }} transition={{ duration: reduced ? 0 : 0.5 }} fill="none" stroke="#ff9d8c" strokeWidth="3" strokeLinejoin="round" />{series.map((p, i) => <g key={p.label}><circle cx={20 + i * 560 / (days - 1)} cy={140 - p.value / max * 112} r="3" fill="#ffb9ab"><title>{`${p.label}: ${p.value} posti`}</title></circle>{(days === 7 || i % 5 === 0) && <text x={20 + i * 560 / (days - 1)} y="165" textAnchor="middle" fill="#c9bfc4" fontSize="10">{p.label}</text>}</g>)}</svg><div className="sa-chart-caption"><span><i /> Posti per data di prenotazione</span></div></section>;
}

function RecentBookings({bookings, onSelect, onNavigate}) {
  return <section className="at-card">
    <div className="at-row">
      <h2>Ultime prenotazioni</h2>
      <button className="at-link" onClick={()=>onNavigate('bookings')}>Tutte <ChevronRight size={16}/></button>
    </div>
    {bookings.slice(0,5).map(b=>{
      const paid = b.subscriberId || b.displayAccredito || b.displayPaid;
      return <button className="at-recent" key={b.id} onClick={()=>onSelect(b)}>
        <span className="at-initials" aria-hidden="true">{b.displayFirstName[0]}{b.displayLastName[0]}</span>
        <span>
          <strong>{[b.displayFirstName,b.displayLastName].filter(Boolean).join(' ') || 'Senza nome'}</strong>
          <small>{b.seats.length===1?'Posto':'Posti'} {b.seats.join(', ')}</small>
        </span>
        <span className="at-paid" data-paid={!!paid}>
          {b.subscriberId?'Abbonato':b.displayAccredito?'Accredito':b.displayPaid?'Pagato':'Da pagare'}
        </span>
        <ChevronRight size={16}/>
      </button>;
    })}
    {!bookings.length && <p className="at-empty">Nessuna prenotazione per questa data.</p>}
  </section>;
}

function Calendar({shows, show, onSelect, onNavigate, saving}) {
  const others=shows.filter(item=>item.id!==show.id);
  return <section className="at-card">
    <div className="at-row">
      <h2>Altre date</h2>
      <button className="at-link" onClick={()=>onNavigate('events')}>Gestisci <ChevronRight size={16}/></button>
    </div>
    {others.slice(0,4).map(item=>{
      const date=dateOf(item.data);
      const format=options=>date.toLocaleString('it-IT',{timeZone:'Europe/Rome',...options});
      return <button key={item.id} className="at-date" disabled={saving} onClick={()=>onSelect(item.id)}>
        <span className="at-calendar">{format({day:'2-digit'})}<small>{format({month:'short'})}</small></span>
        <span><strong>{item.titolo}</strong><small>{format({weekday:'long',hour:'2-digit',minute:'2-digit'})}</small></span>
        <ChevronRight size={16}/>
      </button>;
    })}
    {!others.length && <p className="at-empty">Nessun’altra data in programma.</p>}
  </section>;
}

export function DashboardOverview({show, shows, bookings, map, occupiedSeatEntries, receiptsReady,
  adminSeatStates, lockedSeats, onNavigate, onSeat, loading, paymentSummary, free, onSelect, saving,
  onBooking, error, availabilityReady}) {
  if (loading && !error) return <div className="sa-skeleton" role="status" aria-label="Caricamento riepilogo"/>;
  if (error) return <p role="alert" className="at-card">Dati non disponibili. Verifica la connessione e ricarica la pagina.</p>;
  if (!show) return <div className="at-card">
    <p className="at-empty">Nessuno spettacolo in programma.</p>
    <button className="at-primary" onClick={()=>onNavigate('events')}><Plus size={18}/>Aggiungi spettacolo</button>
  </div>;
  const official = hasOfficialSeatMap(show);
  const capacity = map.flat().filter(Boolean).length;
  const count = paymentSummary.totalSeats;
  const rate = capacity ? Math.round(count / capacity * 100) : 0;
  return <>
    <dl className="at-figures">
      <div>
        <dt><Ticket/>Prenotati</dt>
        <dd>{count} {official&&<small>/ {capacity}</small>}</dd>
        {official&&<progress value={count} max={capacity} aria-label={'Sala occupata al '+rate+'%'}/>}
      </div>
      <div><dt><Theater/>Posti liberi</dt><dd>{official && availabilityReady ? free : '—'}</dd></div>
      <div><dt><Users/>Da pagare</dt><dd>{paymentSummary.unpaidSeats} <small>{paymentSummary.unpaidSeats===1?'posto':'posti'}</small></dd></div>
      <div><dt><CreditCard/>Incasso</dt><dd>{receiptsReady ? money(paymentSummary.totalEuro) : '—'}</dd></div>
    </dl>
    <div className="at-columns">
      <RecentBookings bookings={bookings} onSelect={onBooking} onNavigate={onNavigate}/>
      <Calendar shows={shows} show={show} onSelect={onSelect} saving={saving} onNavigate={onNavigate}/>
    </div>
    <details className="at-fold">
      <summary>Biglietti e incassi <ChevronDown size={18}/></summary>
      <TicketBreakdown summary={paymentSummary}/>
      {receiptsReady && <RevenueBreakdown summary={paymentSummary}/>}
    </details>
    <details className="at-fold">
      <summary>Andamento prenotazioni <ChevronDown size={18}/></summary>
      <Trend bookings={bookings}/>
    </details>
    {official && <details className="at-fold">
      <summary>Piantina della sala <ChevronDown size={18}/></summary>
      <AdminSeatMap occupiedSeatEntries={occupiedSeatEntries} map={map} adminOccupiedSeats={new Set(occupiedSeatEntries.keys())}
        adminSeatStates={adminSeatStates} lockedSeats={lockedSeats} vipSeats={new Set((show.vipSeats || []).map(String))}
        onToggle={onSeat}/>
    </details>}
  </>;
}
const inputDate = (value) => {
  const d = dateOf(value);
  return Number.isNaN(+d) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
export function EventTimeline({ shows, onSelect }) {
  const editor = useRef(null);
  const [draft, setDraft] = useState(null), [busy, setBusy] = useState(false), [status, setStatus] = useState(""), [offset, setOffset] = useState(0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = /* @__PURE__ */ new Date();
    d.setDate(d.getDate() + offset + i);
    d.setHours(0, 0, 0, 0);
    return d;
  });
  useEffect(() => {
    if (draft) {
      editor.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      editor.current?.querySelector("input")?.focus({ preventScroll: true });
    }
  }, [draft?.show.id, draft?.copy]);
  function edit(show, copy = false, date = null) {
    setStatus("");
    setDraft({ show, copy, title: show.titolo || "", price: ((show.prezzoBase ?? 1200)/100).toFixed(2).replace(".",","), descrizione: show.descrizione || "", regista: show.regista || "", attori: Array.isArray(show.attori) ? show.attori.join(", ") : show.attori || "", date: date || inputDate(show.data) });
  }
  async function save(e) {
    e.preventDefault();
    if (!draft || busy) return;
    const date = new Date(draft.date);
    if (!draft.title.trim() || !Number.isFinite(+date)) {
      setStatus("Inserisci titolo e data validi.");
      return;
    }
    let priceCents;
    try {priceCents=priceToCents(draft.price);} catch(error) {setStatus(error.message);return;}
    setBusy(true);
    try {
      if (draft.copy) {
        const source = draft.show, replica = { titolo: draft.title.trim(), data: date.toISOString(), prenotazioniChiuse: false, createdAt: new Date().toISOString() };
        for (const key of ["seatMapKey", "prezzoBase", "prezzo", "price", "ticketPrice", "descrizione", "locandina", "locandinaUrl", "bannerUrl", "imageUrl", "luogo", "vipSeats", "attivo", "modalitaCassa", "onlineBookingLimit"]) if (source[key] !== void 0) replica[key] = source[key];
        Object.assign(replica, {prezzoBase:priceCents,descrizione:draft.descrizione.trim(),regista:draft.regista.trim(),attori:draft.attori.trim()});
        await saveShow(null, replica);
      } else await saveShow(draft.show.id, { titolo: draft.title.trim(), data: date.toISOString(), prezzoBase:priceCents, descrizione:draft.descrizione.trim(), regista:draft.regista.trim(), attori:draft.attori.trim() });
      setDraft(null);
      setStatus("Programmazione aggiornata.");
    } catch {
      setStatus("Salvataggio non riuscito. Verifica connessione e permessi, poi riprova.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="sa-panel sa-timeline"><div className="sa-panel-heading"><div><div className="sa-eyebrow">DATE E REPLICHE</div><h2>Programmazione</h2><p>Usa Modifica per cambiare titolo, data, prezzo o dettagli. Aggiungi replica crea una nuova data senza prenotazioni.</p></div><div className="sa-week-controls"><button onClick={() => setOffset((v) => v - 7)} aria-label="Settimana precedente">←</button><button onClick={() => setOffset(0)}>Oggi</button><button onClick={() => setOffset((v) => v + 7)} aria-label="Settimana successiva">→</button></div></div><details className="sa-calendar-disclosure"><summary>Apri il calendario settimanale</summary><div className="sa-calendar">{days.map((day) => <div className="sa-calendar-day" key={+day} onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
    e.preventDefault();
    const show = shows.find((s) => s.id === e.dataTransfer.getData("text/plain"));
    if (!show) return;
    const d = dateOf(show.data), next = new Date(day);
    next.setHours(d.getHours(), d.getMinutes());
    edit(show, false, inputDate(next));
  }}><header><span>{day.toLocaleDateString("it-IT", { weekday: "short" })}</span><strong>{day.getDate()}</strong><small>{day.toLocaleDateString("it-IT", { month: "short" })}</small></header>{shows.filter((s) => dateOf(s.data).toDateString() === day.toDateString()).map((show) => <article className="sa-event" draggable key={show.id} onDragStart={(e) => {
    e.dataTransfer.setData("text/plain", show.id);
    e.dataTransfer.effectAllowed = "move";
  }}><time>{dateOf(show.data).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</time><strong>{show.titolo}</strong><button onClick={() => edit(show)}>Modifica</button><button aria-label={`Replica ${show.titolo}`} onClick={() => edit(show, true)}><Copy size={13} /> Replica</button></article>)}</div>)}</div></details><div className="sa-event-list">{shows.map((show) => <div key={show.id}><CalendarDays size={18} /><span><strong>{show.titolo}</strong><small>{dateOf(show.data).toLocaleString("it-IT")}</small></span><button onClick={() => onSelect(show.id)}>Sala</button><button onClick={() => edit(show)}>Modifica</button><button aria-label={`Replica ${show.titolo}`} onClick={() => edit(show, true)}><Copy size={16} /> Aggiungi replica</button></div>)}{!shows.length && <p className="sa-empty">Non ci sono spettacoli programmati.</p>}</div>{status && <p role="status" className="sa-status">{status}</p>}{draft && <form ref={editor} className="sa-event-editor" onSubmit={save}><h3>{draft.copy ? "Replica spettacolo" : "Modifica spettacolo"}</h3><label>Titolo<input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required /></label><label>Data e ora<input type="datetime-local" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} required /></label><label>Prezzo base in cassa (€)<input inputMode="decimal" value={draft.price} onChange={e=>setDraft({...draft,price:e.target.value})} required aria-describedby="admin-price-note" /><small id="admin-price-note">Per gli acquisti online il totale include 0,50 € in più a posto.</small></label><label>Trama<textarea rows={6} maxLength={12000} value={draft.descrizione} onChange={e=>setDraft({...draft,descrizione:e.target.value})} /></label><label>Regia<input maxLength={500} value={draft.regista} onChange={e=>setDraft({...draft,regista:e.target.value})} /></label><label>Attori<textarea rows={3} maxLength={3000} value={draft.attori} onChange={e=>setDraft({...draft,attori:e.target.value})} placeholder="Nomi degli attori, separati da virgole" /></label><p>{draft.copy ? "Viene creato un nuovo spettacolo senza prenotazioni." : "Il salvataggio aggiorna lo spettacolo esistente per tutti gli utenti."}</p><div><button type="button" disabled={busy} onClick={() => setDraft(null)}>Annulla</button><button className="sa-primary" disabled={busy}>{busy ? "Salvataggio\u2026" : "Salva programmazione"}</button></div></form>}</section>;
}
export function SwipeBooking({onEdit,onRemove,children,...props}) {
 return <div className="sa-swipe-wrap"><div {...props}>{children}</div></div>;
}
