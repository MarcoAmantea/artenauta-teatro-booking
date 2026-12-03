import {futureReplicas,changedReplicaFields} from '../lib/replicaEdits.mjs';
import {useEffect,useRef,useState} from 'react';
import {CalendarDays,Copy,UploadCloud,Trash2} from 'lucide-react';
import {saveShow,invoke} from '../lib/backend';
import {priceToCents} from '../lib/showPrice.mjs';
import {preparePoster} from '../lib/poster.mjs';
import {officialSeatMapKey} from '../lib/seatMaps';
import AdminSaveModal from './AdminSaveModal';
import pricingPolicy from '../../functions/booking-policy.json';
const priceInput=cents=>(cents/100).toFixed(2).replace('.',',');
const date=v=>v?.toDate?.()||new Date(v?.seconds?v.seconds*1000:v);
const inputDate=v=>{const d=date(v);return Number.isNaN(+d)?'':`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};
export default function SimpleEventTimeline({shows,onSelect,venueId}){
 const [draft,setDraft]=useState(null),[feedback,setFeedback]=useState(null),[deleting,setDeleting]=useState(null),[busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState('');const editor=useRef(null);
 useEffect(()=>{if(draft){editor.current?.scrollIntoView({block:'start',behavior:'smooth'});editor.current?.querySelector('[name="showTitle"]')?.focus({preventScroll:true});}},[draft?.key]);
 function edit(show={},copy=false){
  setError('');
  const prezzoBase=show.prezzoBase??pricingPolicy.defaultFullPriceCents;
  const riduzioniAttive=show.id ? show.riduzioniAttive===true : true;
  const integrazioneRidotti=riduzioniAttive && show.integrazioneRidotti===true;
  const modalitaCassa=show.modalitaCassa??'libera';
  const prezzoRidotto=riduzioniAttive ? show.prezzoRidotto??pricingPolicy.defaultReducedPriceCents : null;
  setDraft({key:crypto.randomUUID(),id:copy?null:show.id,source:show,replicaScope:'single',replicas:copy?[]:futureReplicas(shows,show),initial:{titolo:show.titolo||'',prezzoBase,riduzioniAttive,prezzoRidotto,integrazioneRidotti,modalitaCassa,descrizione:show.descrizione||'',regista:show.regista||'',attori:Array.isArray(show.attori)?show.attori.join(', '):show.attori||'',locandinaUrl:show.locandinaUrl||'',attivo:show.attivo!==false,onlineBookingLimit:show.onlineBookingLimit??null,prenotazioniChiuse:!!show.prenotazioniChiuse,eventoSpeciale:!!show.eventoSpeciale},special:!!show.eventoSpeciale,copy,title:show.titolo||'',date:show.data?inputDate(show.data):'',price:priceInput(prezzoBase),reductions:riduzioniAttive,reductionTopUp:integrazioneRidotti,cashMode:modalitaCassa,reducedPrice:priceInput(prezzoRidotto??pricingPolicy.defaultReducedPriceCents),description:show.descrizione||'',director:show.regista||'',actors:Array.isArray(show.attori)?show.attori.join(', '):show.attori||'',poster:show.locandinaUrl||'',active:show.attivo!==false,limit:show.onlineBookingLimit==null?'':String(show.onlineBookingLimit),closed:copy?false:!!show.prenotazioniChiuse});}
 async function save(e){e.preventDefault();if(busy||uploading)return;setError('');let cents,reduced=null;
  try{
   cents=priceToCents(draft.price);
   if(draft.reductions){
    reduced=priceToCents(draft.reducedPrice);
    if(reduced>=cents) throw new Error('Il prezzo ridotto deve essere inferiore al prezzo intero.');
   }
  }catch(e){setError(e.message);return;}
  const title=draft.title.trim();const limit=draft.limit===''?null:Number(draft.limit);if(limit!==null&&(!Number.isInteger(limit)||limit<0)){setError('Inserisci un limite intero non negativo.');return;}setBusy(true);setFeedback({phase:'pending',title:'Prepariamo la scena…',detail:title});try{const data={titolo:title,data:new Date(draft.date).toISOString(),prezzoBase:cents,riduzioniAttive:draft.reductions,prezzoRidotto:reduced,integrazioneRidotti:draft.reductions&&draft.reductionTopUp,modalitaCassa:draft.cashMode,descrizione:draft.description.trim(),regista:draft.director.trim(),attori:draft.actors.trim(),locandinaUrl:draft.poster,attivo:draft.active,onlineBookingLimit:limit,prenotazioniChiuse:draft.closed,eventoSpeciale:draft.special};for(const key of ['luogo','whatsappNumber','telefonoWhatsapp','whatsapp','phone','telefono'])if(draft.source[key]!==undefined)data[key]=draft.source[key];if(draft.useOfficialMap)data.seatMapKey=officialSeatMapKey;if(!draft.id&&draft.reserveSubscribers)data.reserveSubscribers=true;const patch=changedReplicaFields(data,draft.initial);const targets=draft.replicaScope==='all'?draft.replicas.filter(s=>+date(s.data)>Date.now()):[];const operations=[{id:draft.id,data},...targets.filter(()=>Object.keys(patch).length).map(s=>({id:s.id,data:patch}))];let saved=0;for(const operation of operations){try{await saveShow(operation.id,operation.data);saved++;}catch(e){throw new Error(saved+' di '+operations.length+' date salvate. '+(e.message||'Errore di connessione.')+' Riprova per completare il salvataggio.');}}setDraft(null);setFeedback({phase:'success',title:'Modifiche salvate!',detail:saved>1?saved+' repliche aggiornate. Ogni data mantiene il proprio orario.':title});}catch(e){setFeedback({phase:'error',title:'Salvataggio non riuscito',detail:e.message||'Riprova tra poco.'});}finally{setBusy(false);}}
 async function remove(){if(!deleting||busy)return;setBusy(true);setFeedback({phase:'pending',title:'Eliminazione in corso…',detail:deleting.titolo});try{await invoke('adminDeleteShow',{id:deleting.id});setFeedback({phase:'success',title:'Spettacolo eliminato',detail:deleting.titolo});setDeleting(null);}catch(e){setFeedback({phase:'error',title:'Spettacolo non eliminato',detail:e.message});}finally{setBusy(false);}}
 const previousDates=shows.filter(show=>show.seatMapKey!==officialSeatMapKey);
 function confirmOfficialMap(){
  setFeedback({phase:'confirm',action:'officialMap',destructive:false,confirmLabel:'Attiva piantina',
    title:'Attivare la piantina ufficiale?',detail:'Verranno aggiornate le date libere da prenotazioni, posti bloccati e pagamenti in corso.'});
 }
 async function applyOfficialMap(){
  if(busy)return;
  setBusy(true);setFeedback({phase:'pending',title:'Aggiorniamo le date…',detail:'Piantina ufficiale del Teatro Diana'});
  let updated=0;const skipped=[];
  try{
   for(const show of previousDates){
    try{await saveShow(show.id,{seatMapKey:officialSeatMapKey});updated++;}
    catch(error){skipped.push(show.titolo+' · '+(error.message||'Riprova tra poco.'));}
   }
   setFeedback({phase:skipped.length?'error':'success',title:'Date aggiornate: '+updated,detail:skipped.join('\n')||'La piantina ufficiale è pronta.'});
  }finally{setBusy(false);}
 }
 return <section className="sa-panel sa-timeline"><div className="sa-panel-heading"><div><h2>Programmazione</h2><p>Crea uno spettacolo o gestisci una data.</p></div><button className="sa-primary" onClick={()=>edit()}>Nuovo spettacolo</button>{previousDates.length>0&&<button type="button" className="sa-secondary" disabled={busy} onClick={confirmOfficialMap}>Attiva piantina ufficiale</button>}</div><div className="sa-event-list">{shows.map(show=><div key={show.id}><CalendarDays size={20}/><span><strong>{show.titolo}</strong><small>{date(show.data).toLocaleString('it-IT')} · {show.prenotazioniChiuse?'Online chiuso':'Online aperto'}</small></span><button onClick={()=>onSelect(show.id)}>Gestisci posti</button><button onClick={()=>edit(show)}>Modifica</button><button onClick={()=>edit(show,true)}><Copy size={16}/> Aggiungi replica</button><button onClick={()=>{setDeleting(show);setFeedback({phase:'confirm',title:'Eliminare '+show.titolo+'?',detail:'Consentito solo senza prenotazioni o pagamenti in corso.'});}}><Trash2 size={16}/> Elimina spettacolo</button></div>)}</div>{!shows.length&&<p className="sa-empty">Nessuno spettacolo. Aggiungi la prima data.</p>}
 {draft&&<form ref={editor} className="sa-event-editor" onSubmit={save}><h3>{draft.id?'Modifica spettacolo':draft.copy?'Nuova replica':'Nuovo spettacolo'}</h3><label>Titolo<input name="showTitle" value={draft.title} required maxLength={280} onChange={e=>setDraft({...draft,title:e.target.value})}/></label><label>Data e ora<input type="datetime-local" value={draft.date} required onChange={e=>setDraft({...draft,date:e.target.value})}/></label><div className="sa-poster-editor"><label>Locandina<span className="sa-poster-picker"><UploadCloud size={28}/><strong>{uploading?'Preparazione immagine…':'Scegli una foto dal computer o dal telefono'}</strong><small>JPG, PNG o WebP · massimo 10 MB</small><input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading||busy} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;setUploading(true);setError('');try{const poster=await preparePoster(f);setDraft(d=>({...d,poster,posterRemoved:false}));}catch(e){setError(e.message);}finally{setUploading(false);}}}/></span>{draft.poster&&<img className="sa-poster-preview" src={draft.poster} alt="Anteprima locandina"/>}</label>{draft.poster?<button type="button" className="sa-remove-poster" disabled={busy||uploading} onClick={()=>{setDraft(d=>({...d,poster:'',posterRemoved:true}));const input=editor.current?.querySelector('input[type="file"]');if(input)input.value='';}}><Trash2 size={18} aria-hidden="true"/> Rimuovi locandina</button>:<small role="status">{draft.posterRemoved?'Locandina rimossa dalla bozza. Premi Salva spettacolo per confermare.':'Nessuna locandina selezionata.'}</small>}</div>
 <fieldset className="ar-show-tariffs">
   <legend>Tariffe biglietti</legend>
   <div className="ar-show-prices">
     <label>{draft.reductions?'Intero in cassa (€)':'Prezzo unico in cassa (€)'}
       <input inputMode="decimal" value={draft.price} required onChange={e=>setDraft({...draft,price:e.target.value})}/>
     </label>
     {draft.reductions && <label>Ridotto under 25 e over 65 (€)
       <input inputMode="decimal" value={draft.reducedPrice} required onChange={e=>setDraft({...draft,reducedPrice:e.target.value})}/>
     </label>}
   </div>
   <label className="sa-check-line"><input type="checkbox" checked={draft.reductions}
     onChange={e=>setDraft({...draft,reductions:e.target.checked})}/>Offri riduzioni under 25 e over 65</label>
   {draft.reductions && <label className="sa-check-line">
     <input type="checkbox" checked={draft.reductionTopUp} onChange={e=>setDraft({...draft,reductionTopUp:e.target.checked})}/>
     <span>Consenti l’integrazione al botteghino<small>Se lo spettatore non ha diritto al ridotto, il botteghino può chiedere la differenza. L’avviso compare prima della conferma.</small></span>
   </label>}
   <small>Gli acquisti online includono 0,50 € in più per biglietto.</small>
 </fieldset>
 <label>Modalità di prenotazione dal sito
   <select className="ar-cash-mode" value={draft.cashMode} onChange={e=>setDraft({...draft,cashMode:e.target.value})}>
     <option value="libera">Online o prenota e paga in cassa</option>
     <option value="conferma">Online o cassa con richiesta di conferma</option>
     <option value="solo-online">Solo pagamento online</option>
   </select>
   {draft.cashMode==='conferma' && <small>Invia le richieste da Presenze. I posti vengono liberati dopo 24 ore senza risposta.</small>}
 </label>
 {draft.id&&draft.source.seatMapKey!==officialSeatMapKey?<label className="sa-check-line"><input type="checkbox" checked={!!draft.useOfficialMap} onChange={e=>setDraft({...draft,useOfficialMap:e.target.checked})}/><span>Usa la piantina ufficiale per questa data<small>Disponibile per date senza prenotazioni, blocchi o pagamenti in corso.</small></span></label>:null}{!draft.id&&!draft.copy&&<label className="sa-check-line"><input type="checkbox" checked={!!draft.reserveSubscribers} onChange={e=>setDraft({...draft,reserveSubscribers:e.target.checked})}/><span>Data unica in abbonamento<small>Assegna subito i posti abituali degli abbonati attivi.</small></span></label>}<label>Limite posti online<input type="number" min="0" step="1" value={draft.limit} placeholder="Nessun limite" onChange={e=>setDraft({...draft,limit:e.target.value})}/></label><label className="sa-check-line"><input type="checkbox" checked={draft.closed} onChange={e=>setDraft({...draft,closed:e.target.checked})}/>Chiudi prenotazioni online</label><label className="sa-check-line"><input type="checkbox" checked={draft.active} onChange={e=>setDraft({...draft,active:e.target.checked})}/>Mostra nella programmazione pubblica</label><label className="sa-check-line"><input type="checkbox" checked={draft.special} onChange={e=>setDraft({...draft,special:e.target.checked})}/>Evento speciale</label><label>Trama<textarea maxLength={12000} rows={5} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})}/></label><label>Regia<input maxLength={500} value={draft.director} onChange={e=>setDraft({...draft,director:e.target.value})}/></label><label>Attori<textarea maxLength={3000} value={draft.actors} onChange={e=>setDraft({...draft,actors:e.target.value})}/></label>{draft.id&&draft.replicas.length>0&&<fieldset className="sa-replica-scope" disabled={busy||uploading}><legend>Dove vuoi salvare le modifiche?</legend><label><input type="radio" name="replicaScope" checked={draft.replicaScope==='single'} onChange={()=>setDraft(d=>({...d,replicaScope:'single'}))}/><span><strong>Solo questa replica</strong><small>Le altre date restano invariate.</small></span></label><label><input type="radio" name="replicaScope" checked={draft.replicaScope==='all'} onChange={()=>setDraft(d=>({...d,replicaScope:'all'}))}/><span><strong>Questa e le altre {draft.replicas.length} repliche future</strong><small>Solo lo stesso spettacolo nella stessa sala.</small></span></label>{draft.replicaScope==='all'&&<div><p>Si applicano alle altre repliche solo i campi modificati: titolo, locandina, prezzo, trama, regia, attori, visibilità, limite e chiusura online. Data e ora cambiano solo per la replica aperta. Le prenotazioni esistenti non vengono modificate.</p><details><summary>Vedi le altre date interessate</summary><ul>{draft.replicas.map(s=><li key={s.id}>{date(s.data).toLocaleString('it-IT')}</li>)}</ul></details></div>}</fieldset>}{error&&<p role="alert">{error}</p>}<div><button type="button" disabled={busy} onClick={()=>setDraft(null)}>Annulla</button><button className="sa-primary" disabled={busy||uploading}>{draft.replicaScope==='all'?'Salva anche sulle altre repliche':'Salva spettacolo'}</button></div></form>}
 {feedback&&<AdminSaveModal state={feedback} onClose={()=>setFeedback(null)} onConfirm={feedback.action==='officialMap'?applyOfficialMap:remove}/>}
 </section>;
}
