import {useMemo,useRef,useState} from 'react';
import {DEFAULT_SMS,renderSms,smsLink,phoneNumber} from '../lib/manualSms.mjs';
import {matchesMessageRecipient,messageRecipientOptions} from '../lib/messageRecipients.mjs';
import './manual-sms.css';
export default function ManualSmsPanel({show,bookings}){
 const [filter,setFilter]=useState('all'),[search,setSearch]=useState(''),[selected,setSelected]=useState(null),[template,setTemplate]=useState(DEFAULT_SMS),[drafts,setDrafts]=useState({}),[notice,setNotice]=useState('');
 const editor=useRef(null);
 const rows=useMemo(()=>bookings.filter(b=>matchesMessageRecipient(b,filter)&&`${b.displayFirstName} ${b.displayLastName} ${b.displayPhone} ${b.seats.join(' ')}`.toLowerCase().includes(search.toLowerCase())),[bookings,filter,search]);
 const booking=bookings.find(b=>b.id===selected&&matchesMessageRecipient(b,filter));
 const text=booking?(drafts[booking.id]??renderSms(template,booking,show)):'';
 const number=booking?phoneNumber(booking.displayPhone):'';
 const href=number&&text.trim()?smsLink(number,text,navigator.userAgent):null;
 async function copy(value){try{await navigator.clipboard.writeText(value);setNotice('Copiato.');}catch{setNotice('Copia non disponibile: seleziona il testo e copialo manualmente.');}}
 function choose(id){setSelected(id);setNotice('');requestAnimationFrame(()=>{editor.current?.scrollIntoView({behavior:'smooth',block:'start'});editor.current?.focus({preventScroll:true});});}
 return <section className="sa-panel manual-sms" aria-labelledby="manual-sms-title">
  <h2 id="manual-sms-title">Conferma prenotazione · SMS singolo</h2>
  <p>Conferma al singolo spettatore la prenotazione, con nome, data e posti. Controlla il testo e apri l’app SMS. Premi tu “Invia” dal tuo numero.</p>
  <small>Nessun servizio SMS a pagamento collegato al sito. Valgono le tariffe del tuo piano telefonico.</small>
  <details><summary>Personalizza il modello delle conferme</summary>
   <label>Modello del messaggio<textarea value={template} onChange={e=>setTemplate(e.target.value)} rows={5}/></label>
   <p className="ms-tokens">Campi automatici: {'{nome}, {cognome}, {spettacolo}, {data}, {ora}, {posti}'}. Le bozze modificate singolarmente restano invariate.</p>
   <button type="button" onClick={()=>setTemplate(DEFAULT_SMS)}>Ripristina modello</button>
  </details>
  <div className="ms-layout"><div>
   <label>Cerca spettatore<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nome, telefono o posto"/></label>
   <label>Destinatari<select value={filter} onChange={e=>{setFilter(e.target.value);setNotice('');}}>{messageRecipientOptions.map(({value,label})=><option key={value} value={value}>{label}</option>)}</select></label>
   <p>{rows.length} prenotazioni</p>
   <div className="ms-recipients">{rows.map(b=><button type="button" key={b.id} aria-pressed={selected===b.id} onClick={()=>choose(b.id)}>
    <strong>{[b.displayFirstName,b.displayLastName].filter(Boolean).join(' ')||'Senza nome'}</strong>
    <span>{b.displayPhone||'Telefono mancante'} · Posti {b.seats.join(', ')}</span>
    <small>{selected===b.id?'Messaggio aperto':'Prepara SMS'}</small>
   </button>)}</div>
   {!rows.length&&<p>Nessuna prenotazione trovata.</p>}
  </div><div ref={editor} tabIndex={-1} className="ms-editor">
   {booking?<>
    <h3>Messaggio per {booking.displayFirstName} {booking.displayLastName}</h3>
    <p className="ms-number">{booking.displayPhone||'Telefono mancante'}</p>
    {!number&&<p role="alert">Numero mancante o non valido. Puoi copiare il messaggio e aggiungere il destinatario nell’app SMS.</p>}
    <label>Testo da inviare<textarea value={text} rows={8} onChange={e=>setDrafts({...drafts,[booking.id]:e.target.value})}/></label>
    <small>{text.length} caratteri. Un testo lungo può essere conteggiato come più SMS.</small>
    <div className="ms-actions">
     {href?<a className="ms-open" href={href}>Apri SMS per questo spettatore</a>:<button disabled>Apri SMS</button>}
     <button type="button" onClick={()=>copy(text)} disabled={!text.trim()}>Copia messaggio</button>
     {number&&<button type="button" onClick={()=>copy(number)}>Copia numero</button>}
     <button type="button" onClick={()=>setDrafts(current=>{const next={...current};delete next[booking.id];return next;})}>Rigenera dai dati</button>
    </div>
    <p>Se l’app non riporta il testo, usa “Copia messaggio”. Da computer serve un’app collegata al telefono; altrimenti apri l’admin sul cellulare.</p>
    <small>Il sito non può verificare se hai premuto “Invia”. Le bozze restano solo in questa schermata. Questo SMS non attiva scadenze o annullamenti automatici.</small>
   </>:<p>Seleziona uno spettatore per vedere il messaggio personalizzato.</p>}
   <p role="status">{notice}</p>
  </div></div>
 </section>;
}
