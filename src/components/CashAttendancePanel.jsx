import { useCallback, useEffect, useState } from 'react';
import { invoke } from '../lib/backend';
import { showTime } from '../lib/programme.mjs';
import './cash-attendance.css';

const labels={
  queued:'In coda', sending:'Invio in corso', pending:'In attesa di risposta', confirmed:'Presenza confermata',
  expired:'Annullata per mancata risposta', failed:'Email non inviata', skipped:'Invio saltato',
  superseded:'Prenotazione aggiornata', cancelled:'Prenotazione annullata', revoked:'Scadenza disattivata',
};
const date=new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Rome'});
const inProgress=status=>status==='queued'||status==='sending';

export default function CashAttendancePanel({show,bookings}) {
  const [requests,setRequests]=useState([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [review,setReview]=useState(false);
  const [message,setMessage]=useState('');
  const cash=bookings.filter(b=>b.paymentMethod==='cash' && b.status==='manual_unpaid' && b.pagato!==true && !b.accredito);
  const byId=new Map(requests.map(r=>[r.id,r]));
  const validEmail=b=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email || '');
  const targets=cash.filter(b=>validEmail(b) && !['pending','confirmed','queued','sending'].includes(byId.get(b.id)?.status));
  const missing=cash.filter(b=>!validEmail(b)).length;
  const future=showTime(show.data)>Date.now();
  const canExpire=showTime(show.data)>Date.now()+86400000;
  const withDeadline=canExpire ? targets.filter(b=>b.attendanceNoticeAccepted===true).length : 0;
  const scheduled=requests.filter(r=>inProgress(r.status)).length;
  const confirmed=requests.filter(r=>r.status==='confirmed').length;
  const refresh=useCallback(async()=>{
    try{setRequests(await invoke('adminListAttendanceRequests',{showId:show.id}));}
    catch(error){setMessage(error.message||'Impossibile aggiornare le conferme.');}
    finally{setLoading(false);}
  },[show.id]);
  useEffect(()=>{refresh();},[refresh]);
  useEffect(()=>{
    if(!scheduled)return;
    const timer=setInterval(refresh,10000);
    return()=>clearInterval(timer);
  },[refresh,scheduled]);

  async function send(){
    setBusy(true);
    try{
      const {queued}=await invoke('adminQueueCashAttendance',{showId:show.id});
      setReview(false);
      setMessage(queued ? queued + ' richieste messe in coda. Puoi cambiare pagina mentre il sistema le invia.' : 'Le richieste per queste prenotazioni sono già partite.');
      await refresh();
    }catch(error){setMessage(error.message||'Impossibile programmare l’invio. Riprova.');}
    finally{setBusy(false);}
  }
  async function revoke(id){
    setBusy(true);
    try{
      await invoke('adminRevokeAttendanceRequest',{id});
      await refresh();
      setMessage('Scadenza disattivata. I posti restano riservati.');
    }catch(error){setMessage(error.message);}
    finally{setBusy(false);}
  }

  const rows=cash.map(b=>({
    id:b.id, name:[b.firstName||b.nome,b.lastName||b.cognome].filter(Boolean).join(' '),
    seats:b.seats, unavailableEmail:!validEmail(b), ...byId.get(b.id),
  }));
  rows.push(...requests.filter(r=>!cash.some(b=>b.id===r.id)));

  return <section className="cash-attendance" aria-labelledby="attendance-heading" aria-busy={busy}>
    <div className="cash-attendance-heading">
      <div>
        <h2 id="attendance-heading">Conferme per chi paga in cassa</h2>
        <p>Invia un’unica richiesta di presenza per ogni prenotazione in cassa ancora da pagare.</p>
      </div>
      <button type="button" className="sa-secondary" disabled={busy||loading} onClick={refresh}>Aggiorna</button>
    </div>
    <p className="cash-attendance-summary">
      <strong>{cash.length}</strong> in cassa · <strong>{scheduled}</strong> in coda · <strong>{confirmed}</strong> confermate
    </p>
    {show.modalitaCassa==='conferma'
      ? <p>Chi ha accettato le condizioni può perdere i posti dopo 24 ore senza risposta. Le altre richieste partono senza scadenza.</p>
      : <p>Per le prossime prenotazioni puoi attivare «Online o cassa con richiesta di conferma» nelle impostazioni dello spettacolo.</p>}
    {missing>0&&<p>{missing} {missing===1?'prenotazione senza email valida':'prenotazioni senza email valida'}. Puoi contattare questi spettatori direttamente.</p>}
    {message&&<p role="status" className="cash-attendance-feedback">{message}</p>}
    {review ? <div className="cash-attendance-review">
      <h3>Inviare la richiesta a {targets.length} {targets.length===1?'prenotazione':'prenotazioni'}?</h3>
      {withDeadline>0 && <p>Scadenza di 24 ore per {withDeadline} {withDeadline===1?'prenotazione':'prenotazioni'}. Senza risposta i posti tornano disponibili.</p>}
      {targets.length>withDeadline && <p>{targets.length-withDeadline} {targets.length-withDeadline===1?'richiesta senza scadenza':'richieste senza scadenza'}.</p>}
      <div className="cash-attendance-actions">
        <button type="button" className="sa-primary" disabled={busy} onClick={send}>{busy?'Preparazione…':'Metti in coda tutte le richieste'}</button>
        <button type="button" className="sa-secondary" disabled={busy} onClick={()=>setReview(false)}>Indietro</button>
      </div>
    </div> : <button type="button" className="sa-primary" disabled={busy||loading||!future||!targets.length}
      onClick={()=>setReview(true)}>Invia a tutti i prenotati in cassa ({targets.length})</button>}
    {rows.length>0&&<ul className="cash-attendance-list">{rows.map(r=><li key={r.id}>
      <div>
        <strong>{r.name||'Spettatore'}</strong>
        <span>Posti {(r.seats||[]).join(', ')}</span>
        <span>{labels[r.status]||(r.unavailableEmail?'Email non disponibile':'Richiesta non inviata')}</span>
        {r.status==='pending'&&<span>{r.deadline?'Scadenza '+date.format(r.deadline):'Nessuna scadenza'}</span>}
      </div>
      {r.status==='pending'&&r.deadline&&<button type="button" className="sa-secondary" disabled={busy}
        onClick={()=>revoke(r.id)}>Disattiva scadenza</button>}
    </li>)}</ul>}
    {loading?<p role="status">Caricamento conferme…</p>:!rows.length&&<p>Nessuna prenotazione in cassa per questa data.</p>}
  </section>;
}
