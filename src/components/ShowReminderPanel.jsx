import {useMemo,useState} from 'react';
import {showReminder,fullShowReminder,eveningGuideUrl,smsMetrics,reminderRecipients,groupSmsLink,showIsToday,smsLink} from '../lib/showReminder.mjs';
import {matchesMessageRecipient,messageRecipientOptions} from '../lib/messageRecipients.mjs';
import './manual-sms.css';
export default function ShowReminderPanel({show,bookings}){
 const [text,setText]=useState(()=>showReminder(show)),[filter,setFilter]=useState('all'),[notice,setNotice]=useState('');
 const source=useMemo(()=>bookings.filter(booking=>matchesMessageRecipient(booking,filter)),[bookings,filter]);
 const recipients=useMemo(()=>reminderRecipients(source),[source]);
 const missing=source.filter(b=>!reminderRecipients([b]).length).length;
 const metrics=smsMetrics(text);
 const href=groupSmsLink(recipients.map(r=>r.phone),text,navigator.userAgent);
 async function copy(value){try{await navigator.clipboard.writeText(value);setNotice('Copiato.');}catch{setNotice('Copia non disponibile. Seleziona il testo e copialo manualmente.');}}
 return <section className="sa-panel manual-sms" aria-labelledby="show-reminder-title">
  <h2 id="show-reminder-title">Promemoria spettacolo · Questa sera</h2>
  <p>Da inviare il giorno dello spettacolo, con orario e link alla guida completa della serata.</p>
  {!showIsToday(show)&&<p role="note">La data selezionata non è oggi. Questo testo dice “questa sera”: usalo il giorno dello spettacolo o modificalo prima dell’invio.</p>}
  <label>Destinatari del promemoria<select value={filter} onChange={e=>{setFilter(e.target.value);setNotice('');}}>{messageRecipientOptions.map(({value,label})=><option key={value} value={value}>{label}</option>)}</select></label>
  <p>{recipients.length} numeri distinti{missing?` · ${missing} prenotazioni senza numero valido`:''}</p>
  <label>Testo del promemoria<textarea rows={12} value={text} onChange={e=>setText(e.target.value)}/></label>
  <p role="status"><strong>{metrics.units}/{metrics.limit} · {metrics.segments} SMS per destinatario</strong>{metrics.encoding==='Unicode'&&<span> · Emoji o simboli speciali riducono lo spazio disponibile.</span>}</p>
  {metrics.segments>1&&<p role="alert">Questo promemoria viene suddiviso in più SMS per destinatario. Il numero indicato dipende dal testo e dalle emoji; verifica le condizioni del tuo piano telefonico.</p>}
  <p><a href={eveningGuideUrl(show)} target="_blank" rel="noopener noreferrer">Apri la guida che vedranno gli spettatori ↗</a></p>
  <div className="ms-actions">
   {href?<a className="ms-open" href={href}>Apri SMS ({recipients.length})</a>:<button disabled>Apri SMS</button>}
   <button type="button" onClick={()=>copy(text)} disabled={!text.trim()}>Copia promemoria</button>
   <button type="button" onClick={()=>copy(recipients.map(r=>r.phone).join(', '))} disabled={!recipients.length}>Copia destinatari</button>
   <button type="button" onClick={()=>setText(showReminder(show))}>Ripristina promemoria</button>
  </div>
  <p>Nell’app del telefono controlla che l’invio sia come SMS separati, non come chat di gruppo, per non condividere i numeri tra spettatori. Se l’app non lo permette, usa gli invii singoli qui sotto.</p>
  <small>Confermi tu l’invio dal telefono. Testi lunghi e più destinatari consumano più SMS del tuo piano. Il sito non può verificare l’avvenuto invio.</small>
  <details><summary>Testo completo per WhatsApp o email</summary><p>Qui restano tutte le informazioni: questo testo lungo non è pensato per un unico SMS.</p><label>Promemoria completo<textarea readOnly rows={12} value={fullShowReminder(show)}/></label><button type="button" onClick={()=>copy(fullShowReminder(show))}>Copia testo completo</button></details>
  <details><summary>Destinatari e invio singolo dello stesso promemoria</summary>
   <div className="ms-recipients">{recipients.map(r=><div key={r.phone}><p><strong>{r.name||'Spettatore'}</strong><br/>{r.phone}</p>{text.trim()&&<a href={smsLink(r.phone,text,navigator.userAgent)}>Apri promemoria per {r.name||r.phone}</a>}</div>)}</div>
   {!recipients.length&&<p>Nessun numero valido per questa selezione.</p>}
  </details>
  <p role="status">{notice}</p>
 </section>;
}
