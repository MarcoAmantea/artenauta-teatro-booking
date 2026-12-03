import { useEffect, useState } from 'react';
import { invoke } from '../lib/backend';
import { showTime } from '../lib/programme.mjs';
import './cash-attendance.css';
const labels={pending:'In attesa',confirmed:'Presenza confermata',expired:'Annullata: nessuna risposta',failed:'Email non inviata',sending:'Invio in corso',superseded:'Prenotazione aggiornata',cancelled:'Prenotazione annullata',revoked:'Scadenza disattivata'};
export default function CashAttendancePanel({show,bookings}) {
 const [requests,setRequests]=useState([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[review,setReview]=useState(false),[message,setMessage]=useState('');
 const unpaid=bookings.filter(b=>b.paymentMethod==='cash' && b.status==='manual_unpaid' && b.pagato!==true && !b.accredito);
 const eligible=unpaid.filter(b=>b.attendanceNoticeAccepted===true);
 const byId=new Map(requests.map(r=>[r.id,r]));
 const future=showTime(show.data)>Date.now()+86400000;
 const targets=eligible.filter(b=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email||'') && !['pending','confirmed','sending'].includes(byId.get(b.id)?.status));
 const missing=eligible.filter(b=>!b.email).length;
 const withoutNotice=unpaid.length-eligible.length;
 async function refresh(){setLoading(true);try{setRequests(await invoke('adminListAttendanceRequests',{showId:show.id}));}catch(e){setMessage(e.message||'Impossibile caricare le conferme.');}finally{setLoading(false);}}
 useEffect(()=>{let active=true;invoke('adminListAttendanceRequests',{showId:show.id}).then(rows=>{if(active)setRequests(rows);}).catch(e=>{if(active)setMessage(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[show.id]);
 async function send(){
  const recipients=[...targets];setReview(false);setBusy(true);let sent=0,failed=0,lastError='';
  for(const b of recipients){
   setMessage(`Invio ${sent+failed+1} di ${recipients.length}… Rimani su questa pagina.`);
   try{const result=await invoke('adminRequestCashAttendance',{id:b.id});if(result.status==='pending')sent++;else failed++;}
   catch(e){failed++;lastError=e.message||'Invio non riuscito.';}
   if(sent+failed<recipients.length)await new Promise(resolve=>setTimeout(resolve,1200));
  }
  await refresh();setMessage(`${sent} richieste inviate.${failed?` ${failed} non inviate: ${lastError || 'prenotazione aggiornata'}`:''}`);setBusy(false);
 }
 async function revoke(id){setBusy(true);try{await invoke('adminRevokeAttendanceRequest',{id});await refresh();setMessage('Scadenza disattivata: i posti restano riservati.');}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 const rows=[...eligible.map(b=>({id:b.id,name:[b.firstName||b.nome,b.lastName||b.cognome].filter(Boolean).join(' '),seats:b.seats,...byId.get(b.id)})),...requests.filter(r=>!eligible.some(b=>b.id===r.id))];
 return <section className="cash-attendance" aria-labelledby="attendance-heading" aria-busy={busy}>
  <div className="cash-attendance-heading"><div><h2 id="attendance-heading">Conferme per chi paga in cassa</h2><p>Invia la richiesta a chi ha accettato questa condizione al momento della prenotazione. Senza risposta entro 24 ore dall’invio, i posti vengono liberati.</p></div><button type="button" className="sa-secondary" disabled={busy||loading} onClick={refresh}>Aggiorna</button></div>
  <p className="cash-attendance-summary"><strong>{eligible.length}</strong> {eligible.length===1?"prenotazione":"prenotazioni"} in cassa · <strong>{requests.filter(r=>r.status==='pending').length}</strong> in attesa · <strong>{requests.filter(r=>r.status==='confirmed').length}</strong> confermate</p>
  {!future&&<p>Non si inviano richieste quando mancano meno di 24 ore allo spettacolo. Contatta direttamente lo spettatore.</p>}
  {withoutNotice>0&&<p>{withoutNotice} {withoutNotice===1?'prenotazione senza preavviso: contatta direttamente lo spettatore.':'prenotazioni senza preavviso: contatta direttamente gli spettatori.'}</p>}
  {missing>0&&<p>Contatta direttamente gli spettatori senza un indirizzo email registrato.</p>}
  {message&&<p role="status" className="cash-attendance-feedback">{message}</p>}
  {review?<div className="cash-attendance-review"><h3>Inviare a {targets.length} {targets.length===1?"prenotazione":"prenotazioni"}?</h3><p>Verrà inviata un’email per prenotazione. Dopo 24 ore dall’invio, le prenotazioni senza conferma saranno annullate. Quelle già pagate o confermate restano escluse.</p><div className="cash-attendance-actions"><button type="button" className="sa-primary" onClick={send}>Invia {targets.length} {targets.length===1?"richiesta":"richieste"}</button><button type="button" className="sa-secondary" onClick={()=>setReview(false)}>Indietro</button></div></div>:<button type="button" className="sa-primary" disabled={busy||loading||!future||!targets.length} onClick={()=>setReview(true)}>{busy?'Invio in corso…':`Richiedi conferma via email (${targets.length})`}</button>}
  <ul className="cash-attendance-list">{rows.map(r=><li key={r.id}><div><strong>{r.name||'Spettatore'}</strong><span>Posti {(r.seats||[]).join(', ')}</span><span>{labels[r.status]||'Richiesta non inviata'}</span>{r.deadline&&<span>Scadenza: {new Date(r.deadline).toLocaleString('it-IT')}</span>}</div>{r.status==='pending'&&<button type="button" className="sa-secondary" disabled={busy} onClick={()=>revoke(r.id)}>Disattiva scadenza</button>}</li>)}</ul>
  {loading?<p role="status">Caricamento conferme…</p>:!rows.length&&<p>Nessuna prenotazione per cui richiedere la conferma.</p>}
 </section>;
}

