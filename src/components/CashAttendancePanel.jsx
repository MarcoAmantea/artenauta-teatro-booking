import { useEffect, useState } from 'react';
import { Phone } from 'lucide-react';
import { invoke, watchRows } from '../lib/backend';
import { showTime } from '../lib/programme.mjs';
import './cash-attendance.css';

const labels={
  queued:'In coda', sending:'Invio in corso', pending:'In attesa di risposta', confirmed:'Presenza confermata',
  expired:'Prenotazione già chiusa', failed:'Email non inviata', skipped:'Invio saltato',
  superseded:'Prenotazione aggiornata', cancelled:'Prenotazione annullata', revoked:'Richiesta disattivata',
};
const date=new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Rome'});
const inProgress=status=>status==='queued'||status==='sending';
const validEmail=booking=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.email || '');
const unpaidCash=b=>b.paymentMethod==='cash' && b.status==='manual_unpaid' && b.pagato!==true && !b.accredito;
const waitForResponse=r=>r?.status==='pending'||r?.status==='confirmed'||inProgress(r?.status);

export default function CashAttendancePanel({show,bookings}) {
  const [requests,setRequests]=useState([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [review,setReview]=useState(false);
  const [message,setMessage]=useState('');
  const [scope,setScope]=useState('cash');
  const [onlyOverdue,setOnlyOverdue]=useState(false);
  const [now,setNow]=useState(Date.now);
  const byId=new Map(requests.map(r=>[r.id,r]));
  const audience=scope==='cash'?bookings.filter(unpaidCash):bookings;
  const targets=audience.filter(b=>validEmail(b)&&!waitForResponse(byId.get(b.id)));
  const missing=audience.filter(b=>!validEmail(b)).length;
  const scheduled=requests.filter(r=>inProgress(r.status)).length;
  const [revision,setRevision]=useState(0);
  const refresh=()=>setRevision(value=>value+1);
  useEffect(()=>{
    let active=true;
    setLoading(true);
    setRequests([]);
    // Only the active show, only while this panel is open. Keep the callable
    // available for older installations during a rolling release.
    const stop=watchRows('attendanceRequests',rows=>{
      if(!active)return;
      setRequests(rows.map(({id,status,respondByMs,expiresAtMs,sentAtMs})=>({
        id,status,sentAtMs,deadline:respondByMs??expiresAtMs??(Number.isFinite(sentAtMs)?sentAtMs+86400000:null)
      })));
      setLoading(false);
    },async()=>{
      try{
        const rows=await invoke('adminListAttendanceRequests',{showId:show.id});
        if(active)setRequests(rows);
      }catch(error){if(active)setMessage(error.message||'Impossibile aggiornare le conferme.');}
      finally{if(active)setLoading(false);}
    },{showId:show.id});
    return()=>{active=false;stop();};
  },[show.id,revision]);
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),15000);
    return()=>clearInterval(timer);
  },[]);

  async function send(){
    setBusy(true);
    try{
      const {queued}=await invoke('adminQueueCashAttendance',{showId:show.id,scope});
      setReview(false);
      setMessage(queued ? (queued===1 ? '1 richiesta in coda.' : queued + ' richieste in coda.') + ' Il sistema le invia anche se cambi pagina.' : 'Nessuna nuova richiesta da inviare.');
    }catch(error){setMessage(error.message||'Impossibile programmare l’invio. Riprova.');}
    finally{setBusy(false);}
  }

  const rows=bookings.map(b=>{
    const request=byId.get(b.id);
    const phone=String(b.phone||b.telefono||'').trim();
    const tel=phone.replace(/[^\d+]/g,'');
    return {...request,id:b.id,seats:b.seats,phone:/^\+?\d{6,15}$/.test(tel)?{display:phone,tel}:null,
      name:[b.firstName||b.nome,b.lastName||b.cognome].filter(Boolean).join(' '),
      overdue:request?.status==='pending'&&Number.isFinite(request.deadline)&&request.deadline<=now,
      unavailableEmail:!validEmail(b)};
  }).filter(r=>r.status||audience.some(b=>b.id===r.id));
  const overdue=rows.filter(r=>r.overdue);
  const confirmed=rows.filter(r=>r.status==='confirmed').length;
  const visible=onlyOverdue?overdue:[...overdue,...rows.filter(r=>!r.overdue)];

  return <section className="cash-attendance" aria-labelledby="attendance-heading" aria-busy={busy}>
    <div className="cash-attendance-heading">
      <div>
        <h2 id="attendance-heading">Conferme di presenza</h2>
        <p>Dopo 24 ore senza risposta, trovi lo spettatore in «Da chiamare». I posti restano riservati.</p>
      </div>
      <button type="button" className="sa-secondary" disabled={busy||loading} onClick={refresh}>Aggiorna</button>
    </div>
    <p className="cash-attendance-summary">
      <strong>{scheduled}</strong> in coda · <strong>{confirmed}</strong> confermate · <strong>{overdue.length}</strong> da chiamare
    </p>
    <label className="cash-attendance-scope">A chi inviare
      <select value={scope} disabled={busy} onChange={event=>{setScope(event.target.value);setReview(false);}}>
        <option value="cash">Chi deve pagare in cassa</option>
        <option value="all">Tutti i prenotati</option>
      </select>
    </label>
    {missing>0&&<p>{missing} {missing===1?'prenotazione senza email valida':'prenotazioni senza email valida'}.</p>}
    {message&&<p role="status" className="cash-attendance-feedback">{message}</p>}
    {review ? <div className="cash-attendance-review">
      <h3>Inviare la richiesta a {targets.length} {targets.length===1?'prenotazione':'prenotazioni'}?</h3>
      <div className="cash-attendance-actions">
        <button type="button" className="sa-primary" disabled={busy||!targets.length}
          onClick={send}>{busy?'Preparazione…':'Metti in coda tutte le richieste'}</button>
        <button type="button" className="sa-secondary" disabled={busy} onClick={()=>setReview(false)}>Indietro</button>
      </div>
    </div> : <button type="button" className="sa-primary" disabled={busy||loading||showTime(show.data)<=now||!targets.length}
      onClick={()=>setReview(true)}>Invia richiesta di presenza ({targets.length})</button>}
    {rows.length>0&&<div className="cash-attendance-view">
      <button type="button" className="sa-secondary" aria-pressed={!onlyOverdue} onClick={()=>setOnlyOverdue(false)}>Tutti</button>
      <button type="button" className="sa-secondary" aria-pressed={onlyOverdue} onClick={()=>setOnlyOverdue(true)}>Da chiamare ({overdue.length})</button>
    </div>}
    {visible.length>0&&<ul className="cash-attendance-list">{visible.map(r=><li key={r.id}>
      <div>
        <strong>{r.name||'Spettatore'}</strong>
        <span>Posti {(r.seats||[]).join(', ')}</span>
        {r.overdue
          ? <span className="cash-attendance-overdue">Da chiamare</span>
          : <span>{labels[r.status]||(r.unavailableEmail?'Email non disponibile':'Richiesta non inviata')}</span>}
        {r.status==='pending'&&Number.isFinite(r.deadline)&&<span>Risposta attesa entro {date.format(r.deadline)}</span>}
      </div>
      {r.overdue&&(r.phone
        ? <a className="cash-attendance-call" href={'tel:'+r.phone.tel} aria-label={'Chiama '+(r.name||'lo spettatore')+' al '+r.phone.display}>
          <Phone aria-hidden="true" size={17}/>{r.phone.display}
        </a>
        : <span>Telefono non disponibile</span>)}
    </li>)}</ul>}
    {loading?<p role="status">Caricamento conferme…</p>:!visible.length&&
      <p>{onlyOverdue?'Nessuno da chiamare.':'Nessuna prenotazione per questa data.'}</p>}
  </section>;
}
