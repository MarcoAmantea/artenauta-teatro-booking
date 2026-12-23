import { useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { invoke, watchRows } from '../lib/backend';
import { titleKey } from '../lib/programme.mjs';
import { showTime } from '../lib/spectatorDocuments';
import AdminSaveModal from './AdminSaveModal';
import AuditoriumSeatMap from './AuditoriumSeatMap';
import layout from '../../functions/diana-official-layout.json';
import './subscriber-panel.css';
const venue={id:'diana',city:'Teatro Diana',layout};

const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
const when = new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const label = m => [m.lastName,m.firstName].join(' ');
function series(show) {
  const date=day.format(showTime(show));
  return JSON.stringify([titleKey(show),Number(date.slice(0,4))-(Number(date.slice(5,7))<9?1:0)]);
}
function assigned(member,show) {
  const entries=Object.entries(member.assignments||{});
  return entries.find(([id])=>id===show.id)||entries.find(([,entry])=>entry.series===series(show));
}
const empty={firstName:'',lastName:'',phone:'',email:'',preferredSeat:'',active:true};

function useFormHeading(){
  const heading=useRef(null);
  useEffect(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'nearest'});},[]);
  return heading;
}
function ProfileForm({member,venue,onClose,confirm,onRemove}) {
  const heading=useFormHeading();
  const [form,setForm]=useState({...empty,...member});
  const [id]=useState(()=>member?.id||crypto.randomUUID());
  const field=(key,value)=>setForm(f=>({...f,[key]:value}));
  function submit(e){
    e.preventDefault();
    const data={id,editing:!!member,firstName:form.firstName,lastName:form.lastName,phone:form.phone,email:form.email,preferredSeat:form.preferredSeat,active:form.active};
    confirm({title:member?'Salvare le modifiche?':'Aggiungere l’abbonato?',detail:[label(form),venue.city,form.preferredSeat?'Posto abituale '+form.preferredSeat:'Posto da scegliere per ogni data',!form.active?'Abbonamento sospeso':''].filter(Boolean).join(' · '),confirmLabel:'Salva scheda',success:'Scheda salvata',run:()=>invoke('adminSaveSubscriber',data)});
  }
  return <form className="ma-member-form" onSubmit={submit}>
    <h3 tabIndex={-1} ref={heading}>{member?'Modifica abbonato':'Nuovo abbonato'}</h3>
    <label>Cognome<input required maxLength={100} value={form.lastName} onChange={e=>field('lastName',e.target.value)}/></label>
    <label>Nome<input required maxLength={100} value={form.firstName} onChange={e=>field('firstName',e.target.value)}/></label>
    <label>Telefono (facoltativo)<input type="tel" autoComplete="tel" maxLength={40} value={form.phone} onChange={e=>field('phone',e.target.value)}/></label>
    <label>Email (facoltativa)<input type="email" autoComplete="email" maxLength={254} value={form.email} onChange={e=>field('email',e.target.value)}/></label>
    <label>Posto abituale<select value={form.preferredSeat} onChange={e=>field('preferredSeat',e.target.value)}><option value="">Scegli di volta in volta</option>{venue.layout.map.map((r,i)=><optgroup key={i} label={'Fila '+venue.layout.rowLabels[i]}>{r.filter(Boolean).map(s=><option key={s} value={s}>{s.includes("PMR") ? "Spazio accessibile " + s.slice(-1) : "Posto " + s.slice(1)}</option>)}</optgroup>)}</select></label>
    {member&&<label><input type="checkbox" checked={form.active} onChange={e=>field('active',e.target.checked)}/> Abbonamento attivo</label>}
    <div className="ma-member-actions"><button>Salva scheda</button><button type="button" onClick={onClose}>Annulla</button>{member&&<button type="button" className="ma-member-remove" onClick={()=>onRemove(member)}>Rimuovi abbonato</button>}</div>
  </form>;
}

function Allocation({member,show,occupied,occupiedSeatEntries,adminSeatStates,locked,ready,onClose,confirm}) {
  const heading=useFormHeading();
  const prior=assigned(member,show),[seat,setSeat]=useState(prior?.[0]===show.id?prior[1].seat:member.preferredSeat||'');
  const own=prior?.[0]===show.id?prior[1].seat:null;
  const taken=s=>s!==own&&(occupied.has(s)||locked.has(s));
  function save(release){
    const destination=when.format(showTime(show))+' · posto '+(release?own:seat);
    const origin=prior&&!release?'Dal posto '+prior[1].seat+' del '+when.format(prior[1].dateMs)+' → ':'';
    const action=release?'Libera posto':prior?'Sposta posto':'Assegna posto';
    confirm({title:action+'?',confirmLabel:action,destructive:release,detail:label(member)+' · '+show.titolo+' · '+origin+destination,success:release?'Posto liberato':prior?'Posto spostato':'Posto assegnato',run:()=>invoke('adminAssignSubscriber',{id:member.id,showId:show.id,seat,release,previousShowId:prior?.[0]||'',previousSeat:prior?.[1].seat||''})});
  }
  return <section className="ma-member-form"><h3 tabIndex={-1} ref={heading}>{label(member)}</h3><p>{show.titolo} · {when.format(showTime(show))}</p>
    {prior&&prior[0]!==show.id&&<p>Il posto {prior[1].seat} del {when.format(prior[1].dateMs)} verrà liberato solo alla conferma dello spostamento.</p>}
    <AuditoriumSeatMap occupiedSeatEntries={occupiedSeatEntries} map={layout.map} admin selectedSeats={seat&&!taken(seat)?[seat]:[]} reservedSeats={occupied} adminSeatStates={adminSeatStates} lockedSeats={locked} onToggle={s=>{if(ready&&!taken(s))setSeat(s);}}/>
    <p>{seat?(taken(seat)?'Il posto '+seat+' è indisponibile. Scegli una poltrona libera.':'Posto scelto: '+seat):'Tocca una poltrona libera.'}</p>
    <div className="ma-member-actions"><button disabled={!ready||!member.active||!seat||taken(seat)||seat===own} onClick={()=>save(false)}>{prior?'Conferma spostamento':'Conferma posto'}</button>
    {own&&<button disabled={!ready} onClick={()=>save(true)}>Libera posto {own}</button>}<button onClick={onClose}>Chiudi</button></div>
  </section>;
}

export default function SubscriberPanel({show,shows,occupied,occupiedSeatEntries,subscriberSeats,adminSeatStates,locked,ready}){
  const [members,setMembers]=useState([]),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
  const [query,setQuery]=useState(''),[editor,setEditor]=useState(null),[activeId,setActiveId]=useState(''), [modal,setModal]=useState(null);
  useEffect(()=>watchRows('subscribers',rows=>{setMembers(rows.sort((a,b)=>label(a).localeCompare(label(b),'it')));setLoaded(true);setError('');},()=>{setError('Elenco non disponibile. Verifica la connessione.');setLoaded(false);}),[]);
  useEffect(()=>{setActiveId('');},[show?.id]);
  const member=members.find(m=>m.id===activeId);
  const solo=show&&shows.filter(s=>series(s)===series(show)).length===1;
  const eligible=solo?members.filter(m=>m.active&&m.preferredSeat&&!assigned(m,show)):[];
  const visible=members.filter(m=>label(m).toLocaleLowerCase('it').includes(query.trim().toLocaleLowerCase('it')));
  const working=useRef(false);
  function close(){setEditor(null);setActiveId('');}
  function confirm(action){setModal({destructive:false,...action,phase:'confirm'});}
  async function perform(){
    if(!modal||modal.phase!=='confirm'||working.current)return;
    working.current=true;
    setModal({...modal,phase:'pending',title:'Operazione in corso…'});
    try{
      const result=await modal.run();
      close();
      setModal({phase:'success',title:modal.success,detail:result?.summary||modal.detail});
    }catch(err){
      setModal({phase:'error',title:'Operazione non completata',detail:err.message||'Riprova tra poco.'});
    }finally{working.current=false;}
  }
  function remove(m){
    const affected=shows.filter(s=>m.assignments?.[s.id]);
    const expectedSeats=Object.fromEntries(affected.map(s=>[s.id,m.assignments[s.id].seat]));
    const list=affected.map(s=>s.titolo+' · '+when.format(showTime(s))+' · posto '+expectedSeats[s.id]);
    confirm({title:'Rimuovere '+label(m)+'?',confirmLabel:'Rimuovi abbonato',destructive:true,
      detail:[venue.city,list.length?'Verranno liberati questi posti:':'Nessun posto da liberare.',...list,'Le prenotazioni delle date passate restano nello storico.'].join('\n'),
      success:'Abbonato rimosso',run:async()=>{const result=await invoke('adminRemoveSubscriber',{id:m.id,expectedSeats});return {summary:label(m)+' · Posti liberati: '+result.released};}});
  }
  function assignUsual(){
    confirm({title:'Assegnare i posti abituali?',confirmLabel:'Assegna posti',success:'Assegnazione terminata',
      detail:[show.titolo+' · '+when.format(showTime(show)),...eligible.map(m=>label(m)+' · posto '+m.preferredSeat)].join('\n'),
      run:async()=>{
        let count=0;const failures=[];
        for(const m of eligible){
          try{await invoke('adminAssignSubscriber',{id:m.id,showId:show.id,seat:m.preferredSeat});count++;}
          catch(err){failures.push(label(m)+' · posto '+m.preferredSeat+': '+err.message);}
        }
        return {summary:['Posti assegnati: '+count,...failures].join('\n')};
      }});
  }
  return <section className="sa-panel ma-members">{modal&&<AdminSaveModal state={modal} onConfirm={perform} onClose={()=>setModal(null)}/>}<header><h2>Abbonati · {venue.city}</h2><button onClick={()=>{setActiveId('');setEditor('new');}}>Nuovo abbonato</button></header>
    <p>Registra ogni persona una volta. Il posto abituale è una preferenza: per riservarlo, scegli una data e conferma l’assegnazione.</p>
    {editor&&<ProfileForm key={editor.id||'new'} member={editor==='new'?null:editor} venue={venue} onClose={close} confirm={confirm} onRemove={remove}/>}
    {error&&<p role="alert">{error}</p>}
    {show?<><h3>{show.titolo}</h3><p>{when.format(showTime(show))} · {subscriberSeats.size} posti abbonati su questa data</p></>:<p>Seleziona uno spettacolo per assegnare i posti.</p>}
    {eligible.length>0&&<button disabled={!ready||!loaded} onClick={assignUsual}>Assegna posti abituali ({eligible.length})</button>}
    {member&&show&&<Allocation occupiedSeatEntries={occupiedSeatEntries} key={show.id+member.id} member={member} show={show} occupied={occupied} locked={locked} adminSeatStates={adminSeatStates} ready={ready&&loaded} onClose={close} confirm={confirm}/>}
    <label>Cerca abbonato<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cognome o nome"/></label>
    {!loaded&&!error&&<p>Caricamento abbonati…</p>}{loaded&&!visible.length&&<p>{members.length?'Nessun abbonato trovato.':'Aggiungi il primo abbonato del teatro.'}</p>}
    <ul>{visible.map(m=>{const a=show&&assigned(m,show);return <li key={m.id}><div><strong>{label(m)}</strong><p>{!m.active?'Sospeso · ':''}{a?<><Star size={14}/> Posto {a[1].seat} · {when.format(a[1].dateMs)}</>:m.preferredSeat?'Posto abituale '+m.preferredSeat:'Senza posto abituale'}</p></div><div className="ma-member-actions"><button disabled={!show||!ready||(!m.active&&!a)} onClick={()=>{setEditor(null);setActiveId(m.id);}}>{a?(a[0]===show.id?'Gestisci posto':'Sposta su questa replica'):'Assegna posto'}</button><button onClick={()=>{setActiveId('');setEditor(m);}}>Gestisci scheda</button></div></li>;})}</ul>
  </section>;
}
