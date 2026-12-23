import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Activity, ArrowUpRight, Bell, CalendarDays, Check, ChevronRight, Copy, CreditCard, LayoutDashboard, LogOut, MessageSquare, Radio, Search, Sparkles, Theater, Ticket, Users, X } from "lucide-react";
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

function Stat({ label, value, detail, icon: Icon, tone, children }) {
  const reduced = useReducedMotion();
  return <motion.article className={`sa-stat ${tone || ""}`} initial={reduced ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}><div className="sa-stat-label">{label}<Icon size={18} /></div><motion.strong key={value} initial={reduced ? false : { opacity: 0.3, y: 4 }} animate={{ opacity: 1, y: 0 }}>{value}</motion.strong>{detail && <small>{detail}</small>}{children}</motion.article>;
}
export function DashboardOverview({ show, shows, bookings, map, occupied, occupiedSeatEntries, receiptsReady, adminSeatStates, lockedSeats = /* @__PURE__ */ new Set(), onNavigate, onSeat, loading, paymentSummary }) {
  const reduced = useReducedMotion();
  const [days, setDays] = useState(7), [simulation, setSimulation] = useState(false), [tick, setTick] = useState(0);
  useEffect(() => {
    if (!simulation) return;
    const t = setInterval(() => setTick((v) => v + 1), 3500);
    return () => clearInterval(t);
  }, [simulation]);
  useEffect(() => {
    setSimulation(false);
    setTick(0);
  }, [show?.id]);
  const seats = map.flat().filter((s) => s != null && s !== "").map(String), capacity = seats.length, count = occupied.size, rate = capacity ? Math.round(count / capacity * 100) : 0;
  const series = useMemo(() => Array.from({ length: days }, (_, i) => {
    const d = /* @__PURE__ */ new Date();
    d.setDate(d.getDate() - days + 1 + i);
    return { date: d, label: d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" }), value: bookings.filter((b) => dateOf(b.createdAt).toDateString() === d.toDateString()).reduce((s, b) => s + b.seats.length, 0) };
  }), [bookings, days]);
  const max = Math.max(1, ...series.map((p) => p.value)), coords = series.map((p, i) => `${20 + i * 560 / (days - 1)},${140 - p.value / max * 112}`).join(" ");
  const demoFree = seats.filter((s) => !occupied.has(s) && !lockedSeats.has(s)), held = new Set(simulation && demoFree.length ? [demoFree[tick % demoFree.length]] : []), vip = new Set(simulation ? demoFree.slice(-4) : []);
  if (loading) return <div className="sa-skeleton-grid" role="status" aria-label="Caricamento dati dashboard">{[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="sa-skeleton" />)}</div>;
  return <>
    <div className="sa-quick-actions" aria-label="Operazioni frequenti"><button onClick={()=>onNavigate("events")}><CalendarDays size={22}/><span><strong>Gestisci spettacoli</strong><small>Crea una data, modifica prezzi e vendite online</small></span><ChevronRight size={20}/></button>
      <button disabled={!show} onClick={()=>onNavigate('map')}><Theater size={22}/><span><strong>Nuova prenotazione</strong><small>Scegli i posti e inserisci lo spettatore</small></span><ChevronRight size={20}/></button>
      <button disabled={!show} onClick={()=>onNavigate('bookings')}><Search size={22}/><span><strong>Cerca una prenotazione</strong><small>Controlla i posti e il pagamento</small></span><ChevronRight size={20}/></button>
    </div>
    <div className="sa-stats"><Stat label="Posti prenotati" value={show ? count : "\u2014"} detail={show ? `su ${capacity} posti in sala` : "Seleziona uno spettacolo"} icon={Ticket} /><Stat label="Riempimento sala" value={show ? `${rate}%` : "\u2014"} detail={show ? `${Math.max(0, capacity - count)} posti ancora disponibili` : "In attesa di selezione"} icon={Users} tone="mint" /><Stat label="Incasso registrato" value={show && receiptsReady ? money(paymentSummary.totalEuro) : "—"} icon={CreditCard} tone="violet">{show && receiptsReady && <RevenueBreakdown summary={paymentSummary} />}</Stat><Stat label="Spettacoli in arrivo" value={shows.length} detail="Nel calendario del teatro" icon={CalendarDays} tone="amber" /></div>
    {show && <TicketBreakdown summary={paymentSummary} />}
    <details className="sa-dashboard-details"><summary>Statistiche, piantina e attività recenti</summary><div className="sa-overview-grid"><section className="sa-panel sa-chart-panel"><div className="sa-panel-heading"><div><div className="sa-eyebrow">PRENOTAZIONI</div><h2>Andamento prenotazioni</h2></div><select aria-label="Periodo del grafico" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>Ultimi 7 giorni</option><option value={30}>Ultimi 30 giorni</option></select></div><div className="sa-chart-total"><strong>{series.reduce((s, p) => s + p.value, 0)}</strong><span>posti prenotati nel periodo</span></div><svg className="sa-chart" viewBox="0 0 600 172" role="img" aria-label={`Posti prenotati giornalieri: ${series.map((p) => `${p.label}: ${p.value}`).join(", ")}`}><defs><linearGradient id="sa-chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ffcc00" stopOpacity=".3" /><stop offset="100%" stopColor="#ffcc00" stopOpacity="0" /></linearGradient></defs>{[28, 65, 102, 140].map((y) => <line key={y} x1="20" y1={y} x2="580" y2={y} stroke="#ffffff0c" strokeDasharray="4 6" />)}<polygon points={`20,140 ${coords} 580,140`} fill="url(#sa-chart-fill)" /><motion.polyline initial={false} animate={{ points: coords }} transition={{ duration: reduced ? 0 : 0.5 }} fill="none" stroke="#ffcc00" strokeWidth="3" strokeLinejoin="round" />{series.map((p, i) => <g key={p.label}><circle cx={20 + i * 560 / (days - 1)} cy={140 - p.value / max * 112} r="3" fill="#ffe680"><title>{`${p.label}: ${p.value} posti`}</title></circle>{(days === 7 || i % 5 === 0) && <text x={20 + i * 560 / (days - 1)} y="165" textAnchor="middle" fill="#9695aa" fontSize="10">{p.label}</text>}</g>)}</svg><div className="sa-chart-caption"><span><i /> Posti per data di prenotazione</span><span>Aggiornamento automatico</span></div></section>
    <section className="sa-panel sa-occupancy"><div className="sa-eyebrow">DISPONIBILITÀ</div><h2>Posti disponibili</h2><div className="sa-ring" style={{ "--progress": `${show ? rate : 0}%` }}><div><strong>{show ? `${rate}%` : "\u2014"}</strong><span>occupazione</span></div></div><div className="sa-occupancy-bottom"><span><i />Disponibili <b>{show ? Math.max(0, capacity - count) : "\u2014"}</b></span><span><i />Prenotati <b>{show ? count : "\u2014"}</b></span></div></section>
    <section className="sa-panel sa-room-panel"><div className="sa-panel-heading"><div><div className="sa-eyebrow">SALA E POSTI</div><h2>{show?.titolo || "La tua prossima serata"}</h2></div><button className="sa-text-button" onClick={() => onNavigate("map")} disabled={!show}>Gestisci sala <ArrowUpRight size={16} /></button></div>{show ? <><AdminSeatMap occupiedSeatEntries={occupiedSeatEntries} map={map} adminOccupiedSeats={occupied} adminSeatStates={adminSeatStates} lockedSeats={/* @__PURE__ */ new Set([...lockedSeats, ...held])} vipSeats={/* @__PURE__ */ new Set([...(show.vipSeats || []).map(String), ...vip])} onToggle={(id) => {
    if (simulation) return;
    onSeat(id);
  }} /></> : <div className="sa-empty"><Theater size={42} /><h3>Pronti ad andare in scena?</h3><p>Seleziona uno spettacolo per esplorare la sala e le prenotazioni.</p></div>}</section>
    <section className="sa-panel sa-recent"><div className="sa-panel-heading"><div><div className="sa-eyebrow">DAL BOTTEGHINO</div><h2>Ultime prenotazioni</h2></div><Activity size={19} /></div>{bookings.slice(0, 5).map((b, i) => <button className="sa-recent-row" key={b.id} onClick={() => onSeat(b.seats[0])}><span className={`sa-person person-${i % 3}`}>{(b.displayFirstName || "?").slice(0, 1)}{b.displayLastName.slice(0, 1)}</span><span><strong>{b.displayFirstName} {b.displayLastName}</strong><small>{b.seats.length} posti · {b.seats.join(", ")}</small></span><span className={`sa-badge ${b.displayPaid ? "paid" : ""}`}>{b.displayAccredito ? "Accredito" : b.displayPaid ? "Pagato" : "Da saldare"}</span></button>)}{!bookings.length && <p className="sa-empty">Nessuna prenotazione per questo spettacolo.</p>}<button className="sa-wide-link" disabled={!show} onClick={() => onNavigate("bookings")}>Tutte le prenotazioni <ChevronRight size={15} /></button><div className="sa-insight"><Sparkles size={19} /><div><strong>Gestisci una prenotazione</strong><p>Seleziona un posto per accedere ai dettagli e al pagamento.</p></div></div></section></div></details>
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
        for (const key of ["seatMapKey", "prezzoBase", "prezzo", "price", "ticketPrice", "descrizione", "locandina", "locandinaUrl", "bannerUrl", "imageUrl", "luogo", "vipSeats", "attivo", "onlineBookingLimit"]) if (source[key] !== void 0) replica[key] = source[key];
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
