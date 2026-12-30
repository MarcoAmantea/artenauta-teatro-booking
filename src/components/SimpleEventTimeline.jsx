import {futureReplicas,changedReplicaFields} from '../lib/replicaEdits.mjs';
import {useEffect,useRef,useState} from 'react';
import {CalendarDays,Copy,UploadCloud,Trash2} from 'lucide-react';
import {saveShow,invoke} from '../lib/backend';
import {priceToCents} from '../lib/showPrice.mjs';
import {posterFileAccept,posterFileHint,preparePoster} from '../lib/poster.mjs';
import {officialSeatMapKey} from '../lib/seatMaps';
import AdminSaveModal from './AdminSaveModal';
import pricingPolicy from '../../functions/booking-policy.json';
const defaultRates = (priceCents = pricingPolicy.defaultReducedPriceCents) =>
  ['under25','over65'].map(id=>({
    id, label:pricingPolicy.ticketLabels[id], priceCents, requirement:pricingPolicy.reductionDocumentNotice,
  }));
const priceInput=cents=>(cents/100).toFixed(2).replace('.',',');
const date=v=>v?.toDate?.()||new Date(v?.seconds?v.seconds*1000:v);
const inputDate=v=>{const d=date(v);return Number.isNaN(+d)?'':`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;};
export default function SimpleEventTimeline({shows,onSelect,venueId}){
 const [draft,setDraft]=useState(null),[feedback,setFeedback]=useState(null),[deleting,setDeleting]=useState(null),[busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState('');const editor=useRef(null);
 useEffect(() => {
  if (!draft?.key) return;
  const form = editor.current;
  form?.scrollIntoView({ block: 'start', behavior: 'instant' });
  form?.elements.showTitle.focus({ preventScroll: true });
 }, [draft?.key]);
 function edit(show={},copy=false){
  setError('');
  const prezzoBase=show.prezzoBase??pricingPolicy.defaultFullPriceCents;
  const riduzioniAttive=show.id ? show.riduzioniAttive===true : true;
  const integrazioneRidotti=riduzioniAttive && show.integrazioneRidotti===true;
  const modalitaCassa=['solo-online','solo-cassa'].includes(show.modalitaCassa)?show.modalitaCassa:'libera';
  const prezzoRidotto=riduzioniAttive ? show.prezzoRidotto??pricingPolicy.defaultReducedPriceCents : null;
  const tariffeRidotte=riduzioniAttive ? show.tariffeRidotte ?? defaultRates(prezzoRidotto) : null;
  const rates=(tariffeRidotte ?? defaultRates()).map(rate=>({...rate,price:priceInput(rate.priceCents)}));
  setDraft({key:crypto.randomUUID(),id:copy?null:show.id,source:show,replicaScope:'single',replicas:copy?[]:futureReplicas(shows,show),initial:{titolo:show.titolo||'',prezzoBase,riduzioniAttive,prezzoRidotto,tariffeRidotte,integrazioneRidotti,modalitaCassa,descrizione:show.descrizione||'',regista:show.regista||'',attori:Array.isArray(show.attori)?show.attori.join(', '):show.attori||'',locandinaUrl:show.locandinaUrl||'',attivo:show.attivo!==false,onlineBookingLimit:show.onlineBookingLimit??null,prenotazioniChiuse:!!show.prenotazioniChiuse,eventoSpeciale:!!show.eventoSpeciale},special:!!show.eventoSpeciale,copy,title:show.titolo||'',date:show.data?inputDate(show.data):'',price:priceInput(prezzoBase),reductions:riduzioniAttive,reductionTopUp:integrazioneRidotti,cashMode:modalitaCassa,rates,description:show.descrizione||'',director:show.regista||'',actors:Array.isArray(show.attori)?show.attori.join(', '):show.attori||'',poster:show.locandinaUrl||'',active:show.attivo!==false,limit:show.onlineBookingLimit==null?'':String(show.onlineBookingLimit),closed:copy?false:!!show.prenotazioniChiuse});}
 function updateRate(id, field, value) {
  setDraft(current=>({...current,rates:current.rates.map(rate=>rate.id===id?{...rate,[field]:value}:rate)}));
 }
 async function save(e){e.preventDefault();if(busy||uploading)return;setError('');let cents,reduced=null,tariffeRidotte=null;
  try{
   cents=priceToCents(draft.price);
   if(draft.reductions){
    tariffeRidotte=draft.rates.map(({id,label,requirement,price})=>({
     id,label:label.trim(),requirement:requirement.trim(),priceCents:priceToCents(price),
    }));
    if(!tariffeRidotte.length) throw new Error('Aggiungi almeno una riduzione o disattiva le riduzioni.');
    if(tariffeRidotte.some(rate=>rate.priceCents>=cents))
      throw new Error('Ogni riduzione deve costare meno dell’intero.');
    const labels=tariffeRidotte.map(rate=>rate.label.toLowerCase());
    if(tariffeRidotte.some(rate=>!rate.label || !rate.requirement) ||
      labels.includes('intero') || new Set(labels).size!==labels.length)
      throw new Error('Indica un nome distinto e un requisito per ogni riduzione.');
    reduced=Math.min(...tariffeRidotte.map(rate=>rate.priceCents));
   }
  }catch(e){setError(e.message);return;}
  const title=draft.title.trim();const limit=draft.limit===''?null:Number(draft.limit);if(limit!==null&&(!Number.isInteger(limit)||limit<0)){setError('Inserisci un limite intero non negativo.');return;}setBusy(true);setFeedback({phase:'pending',title:'Prepariamo la scena…',detail:title});try{const data={titolo:title,data:new Date(draft.date).toISOString(),prezzoBase:cents,riduzioniAttive:draft.reductions,prezzoRidotto:reduced,tariffeRidotte,integrazioneRidotti:draft.reductions&&draft.reductionTopUp,modalitaCassa:draft.cashMode,descrizione:draft.description.trim(),regista:draft.director.trim(),attori:draft.actors.trim(),locandinaUrl:draft.poster,attivo:draft.active,onlineBookingLimit:limit,prenotazioniChiuse:draft.closed,eventoSpeciale:draft.special};for(const key of ['luogo','whatsappNumber','telefonoWhatsapp','whatsapp','phone','telefono'])if(draft.source[key]!==undefined)data[key]=draft.source[key];if(draft.useOfficialMap)data.seatMapKey=officialSeatMapKey;if(!draft.id&&draft.reserveSubscribers)data.reserveSubscribers=true;const patch=changedReplicaFields(data,draft.initial);
  // An open editor must never overwrite a suspension made from the calendar.
  if(draft.id){delete data.prenotazioniChiuse;delete patch.prenotazioniChiuse;}
  const targets=draft.replicaScope==='all'?draft.replicas.filter(s=>+date(s.data)>Date.now()):[];const operations=[{id:draft.id,data},...targets.filter(()=>Object.keys(patch).length).map(s=>({id:s.id,data:patch}))];let saved=0;for(const operation of operations){try{await saveShow(operation.id,operation.data);saved++;}catch(e){throw new Error(saved+' di '+operations.length+' date salvate. '+(e.message||'Errore di connessione.')+' Riprova per completare il salvataggio.');}}setDraft(null);setFeedback({phase:'success',title:'Modifiche salvate!',detail:saved>1?saved+' repliche aggiornate. Ogni data mantiene il proprio orario.':title});}catch(e){setFeedback({phase:'error',title:'Salvataggio non riuscito',detail:e.message||'Riprova tra poco.'});}finally{setBusy(false);}}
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
 async function uploadPoster(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  event.target.value = '';
  const key = draft.key;
  setUploading(true);
  setError('');
  try {
   const poster = await preparePoster(file);
   setDraft(current => current?.key === key ? { ...current, poster, posterRemoved: false } : current);
  } catch (problem) {
   setError(problem.message);
  } finally {
   setUploading(false);
  }
 }

 return (
  <section className="sa-panel sa-timeline">
   <div className="sa-panel-heading">
    <h2>Date in programma</h2>
    <div className="sa-show-tools">
     <button type="button" className="sa-primary" disabled={busy || uploading} onClick={() => edit()}>
      Nuovo spettacolo
     </button>
     {previousDates.length > 0 && (
      <button type="button" className="sa-secondary" disabled={busy || uploading} onClick={confirmOfficialMap}>
       Attiva piantina ufficiale
      </button>
     )}
    </div>
   </div>

   {draft && (
    <form ref={editor} className="sa-event-editor sa-show-editor" onSubmit={save} aria-labelledby="sa-show-editor-title"
     onInvalid={event => {
      const details = event.target.closest("details");
      if (details) details.open = true;
     }}>
     <h3 id="sa-show-editor-title">{draft.id ? 'Modifica spettacolo' : draft.copy ? 'Nuova replica' : 'Nuovo spettacolo'}</h3>
     <div className="sa-show-basics">
      <label>Titolo
       <input name="showTitle" value={draft.title} required maxLength={280}
        onChange={event => setDraft({ ...draft, title: event.target.value })} />
      </label>
      <label>Data e ora
       <input name="showDate" type="datetime-local" value={draft.date} required
        onChange={event => setDraft({ ...draft, date: event.target.value })} />
      </label>
     </div>

     <fieldset className="sa-show-editor-group ar-show-tariffs">
      <legend>Tariffe biglietti</legend>
      <label className="sa-check-line">
       <input type="checkbox" checked={draft.reductions}
        onChange={event => setDraft({ ...draft, reductions: event.target.checked })} />
       Offri biglietti ridotti
      </label>
      <div className="ar-show-prices">
       <label>{draft.reductions ? 'Intero in cassa (€)' : 'Prezzo unico in cassa (€)'}
        <input inputMode="decimal" value={draft.price} required
         onChange={event => setDraft({ ...draft, price: event.target.value })} />
       </label>
      </div>
      {draft.reductions && <>
       {draft.rates.map((rate,index)=><fieldset key={rate.id} className="sa-show-editor-group ar-reduced-rate">
        <legend>Riduzione {index+1}</legend>
        <div className="ar-show-prices">
         <label>Nome tariffa
          <input value={rate.label} required maxLength={65} placeholder="Es. Under 18 o Studenti"
           onChange={event=>updateRate(rate.id,'label',event.target.value)} />
         </label>
         <label>Prezzo in cassa (€)
          <input value={rate.price} required inputMode="decimal" placeholder="Es. 10,00"
           onChange={event=>updateRate(rate.id,'price',event.target.value)} />
         </label>
        </div>
        <label>Chi può usarla e cosa mostrare
         <input value={rate.requirement} required maxLength={140} placeholder="Es. Fino a 17 anni, con documento"
          onChange={event=>updateRate(rate.id,'requirement',event.target.value)} />
        </label>
        <button type="button" className="sa-secondary" aria-label={'Rimuovi riduzione '+(index+1)}
         onClick={()=>setDraft(current=>({...current,rates:current.rates.filter(item=>item.id!==rate.id)}))}>Rimuovi riduzione</button>
       </fieldset>)}
       <div><button type="button" className="sa-secondary" disabled={draft.rates.length>=8}
        onClick={()=>setDraft(current=>({...current,rates:[...current.rates,{
          id:'reduced-'+crypto.randomUUID(),label:'',requirement:'',price:'',
        }]}))}>Aggiungi riduzione</button></div>
      </>}
      {draft.reductions && (
       <label className="sa-check-line">
        <input type="checkbox" checked={draft.reductionTopUp}
         onChange={event => setDraft({ ...draft, reductionTopUp: event.target.checked })} />
        <span>Consenti l’integrazione al botteghino
         <small>Se manca il requisito per il ridotto, il botteghino può chiedere la differenza.</small>
        </span>
       </label>
      )}
      {draft.cashMode!=='solo-cassa' && <small>Gli acquisti online includono 0,50 € in più per biglietto.</small>}
     </fieldset>

     <details className="sa-show-details">
      <summary>Pubblicazione e prenotazioni</summary>
      <div className="sa-show-detail-fields">
       <label>Modalità di prenotazione dal sito
        <select className="ar-cash-mode" value={draft.cashMode}
         onChange={event => setDraft({ ...draft, cashMode: event.target.value })}>
         <option value="libera">Online o prenota e paga in cassa</option>
         <option value="solo-online">Solo pagamento online</option>
         <option value="solo-cassa">Solo prenota e paga in cassa</option>
        </select>
       </label>
       {draft.cashMode!=='solo-cassa' && <label>Limite posti online
        <input type="number" min="0" step="1" value={draft.limit} placeholder="Nessun limite"
         onChange={event => setDraft({ ...draft, limit: event.target.value })} />
       </label>}
       {!draft.id && <label className="sa-check-line">
        <input type="checkbox" checked={draft.closed} onChange={event => setDraft({ ...draft, closed: event.target.checked })} />
        Sospendi le prenotazioni dal sito
       </label>}
       <label className="sa-check-line">
        <input type="checkbox" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} />
        Mostra nella programmazione pubblica
       </label>
       <label className="sa-check-line">
        <input type="checkbox" checked={draft.special} onChange={event => setDraft({ ...draft, special: event.target.checked })} />
        Evento speciale
       </label>
       {draft.id && draft.source.seatMapKey !== officialSeatMapKey && (
        <label className="sa-check-line">
         <input type="checkbox" checked={!!draft.useOfficialMap}
          onChange={event => setDraft({ ...draft, useOfficialMap: event.target.checked })} />
         <span>Usa la piantina ufficiale per questa data
          <small>Disponibile per date senza prenotazioni, blocchi o pagamenti in corso.</small>
         </span>
        </label>
       )}
       {!draft.id && !draft.copy && (
        <label className="sa-check-line">
         <input type="checkbox" checked={!!draft.reserveSubscribers}
          onChange={event => setDraft({ ...draft, reserveSubscribers: event.target.checked })} />
         <span>Data unica in abbonamento<small>Assegna subito i posti abituali degli abbonati attivi.</small></span>
        </label>
       )}
      </div>
     </details>

     <details className="sa-show-details">
      <summary>Locandina, trama e cast</summary>
      <div className="sa-show-detail-fields">
       <div className="sa-poster-editor">
        <label>Locandina
         <span className="sa-poster-picker">
          <UploadCloud size={26} aria-hidden="true" />
          <strong>{uploading ? 'Preparazione locandina…' : 'Scegli un file dal computer o dal telefono'}</strong>
          <small>{posterFileHint}</small>
          <input type="file" accept={posterFileAccept} disabled={uploading || busy} onChange={uploadPoster} />
         </span>
        </label>
        {draft.poster ? (
         <>
          <img className="sa-poster-preview" src={draft.poster} alt="Anteprima locandina" />
          <button type="button" className="sa-remove-poster" disabled={busy || uploading}
           onClick={() => setDraft(current => ({ ...current, poster: '', posterRemoved: true }))}>
           <Trash2 size={18} aria-hidden="true" /> Rimuovi locandina
          </button>
         </>
        ) : draft.posterRemoved && <small role="status">Premi «Salva spettacolo» per confermare la rimozione.</small>}
       </div>
       <label>Trama
        <textarea maxLength={12000} rows={5} value={draft.description}
         onChange={event => setDraft({ ...draft, description: event.target.value })} />
       </label>
       <label>Regia
        <input maxLength={500} value={draft.director} onChange={event => setDraft({ ...draft, director: event.target.value })} />
       </label>
       <label>Attori
        <textarea maxLength={3000} rows={3} value={draft.actors}
         onChange={event => setDraft({ ...draft, actors: event.target.value })} />
       </label>
      </div>
     </details>

     {draft.id && draft.replicas.length > 0 && (
      <fieldset className="sa-replica-scope" disabled={busy || uploading}>
       <legend>Dove vuoi salvare le modifiche?</legend>
       <label>
        <input type="radio" name="replicaScope" checked={draft.replicaScope === 'single'}
         onChange={() => setDraft(current => ({ ...current, replicaScope: 'single' }))} />
        <strong>Solo questa replica</strong>
       </label>
       <label>
        <input type="radio" name="replicaScope" checked={draft.replicaScope === 'all'}
         onChange={() => setDraft(current => ({ ...current, replicaScope: 'all' }))} />
        <strong>Anche sulle altre {draft.replicas.length} repliche future</strong>
       </label>
       {draft.replicaScope === 'all' && (
        <div>
         <p>Data e ora si modificano per la replica aperta. Gli altri campi modificati si applicano anche a queste date.</p>
         <ul>{draft.replicas.map(show => <li key={show.id}>{date(show.data).toLocaleString('it-IT',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Rome'})}</li>)}</ul>
        </div>
       )}
      </fieldset>
     )}
     {error && <p role="alert" className="sa-show-editor-error">{error}</p>}
     <div className="sa-show-editor-actions">
      <button type="button" disabled={busy || uploading} onClick={() => setDraft(null)}>Annulla</button>
      <button type="submit" className="sa-primary" disabled={busy || uploading}>
       {draft.replicaScope === 'all' ? 'Salva anche sulle altre repliche' : 'Salva spettacolo'}
      </button>
     </div>
    </form>
   )}

   <div className="sa-event-list">
    {shows.map(show => (
     <div key={show.id} className="sa-show-row">
      <div className="sa-show-row-name">
       <CalendarDays size={20} aria-hidden="true" />
       <span>
        <strong>{show.titolo}</strong>
        <small>{date(show.data).toLocaleString('it-IT',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Rome'})} · {show.prenotazioniChiuse ? 'Prenotazioni sospese' : show.modalitaCassa==='solo-cassa' ? 'Solo in cassa' : show.modalitaCassa==='solo-online' ? 'Solo online' : 'Online e in cassa'}</small>
       </span>
      </div>
      <div className="sa-show-row-actions">
       <button type="button" onClick={() => onSelect(show.id)}>Gestisci posti</button>
       <button type="button" disabled={uploading || busy} onClick={() => edit(show)}>Modifica</button>
       <button type="button" disabled={uploading || busy} onClick={() => edit(show, true)}>
        <Copy size={16} aria-hidden="true" /> Nuova replica
       </button>
       <button type="button" disabled={uploading || busy} onClick={() => {
        setDeleting(show);
        setFeedback({ phase: 'confirm', title: 'Eliminare ' + show.titolo + '?',
         detail: 'Consentito solo senza prenotazioni o pagamenti in corso.' });
       }}>
        <Trash2 size={16} aria-hidden="true" /> Elimina data
       </button>
      </div>
     </div>
    ))}
   </div>
   {!shows.length && <p className="sa-empty">Nessuno spettacolo. Aggiungi la prima data.</p>}
   {feedback && (
    <AdminSaveModal state={feedback} onClose={() => setFeedback(null)}
     onConfirm={feedback.action === 'officialMap' ? applyOfficialMap : remove} />
   )}
  </section>
 );
}
