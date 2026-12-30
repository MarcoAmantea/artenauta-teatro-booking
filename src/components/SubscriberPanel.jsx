import { useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { invoke, watchRows } from '../lib/backend';
import { titleKey } from '../lib/programme.mjs';
import { showTime } from '../lib/spectatorDocuments';
import AdminSaveModal from './AdminSaveModal';
import SubscriberSeatPicker, { SeatSurface } from './SubscriberSeatPicker';
import layout from '../../functions/diana-official-layout.json';
import './subscriber-panel.css';
const venue={id:'diana',city:'Teatro Diana'};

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
function ProfileForm({member,members,onClose,confirm,onRemove}) {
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
    <div className="ms-person">
      <strong>Posto abituale</strong>
      <SubscriberSeatPicker title="Posto abituale" note="Il posto sarà riservato quando assegni gli spettacoli."
        value={form.preferredSeat} onChange={seat=>field('preferredSeat',seat)}
        unavailable={()=>new Set(members.filter(m=>m.id!==id&&m.active&&m.preferredSeat).map(m=>m.preferredSeat))}/>
    </div>
    {member&&<label><input type="checkbox" checked={form.active} onChange={e=>field('active',e.target.checked)}/> Abbonamento attivo</label>}
    <div className="ma-member-actions"><button>Salva scheda</button><button type="button" onClick={onClose}>Annulla</button>{member&&<button type="button" className="ma-member-remove" onClick={()=>onRemove(member)}>Rimuovi abbonato</button>}</div>
  </form>;
}

function Allocation({member,show,occupied,occupiedSeatEntries,adminSeatStates,locked,ready,onClose,confirm}) {
  const heading=useFormHeading();
  const prior=assigned(member,show),[seat,setSeat]=useState(prior?.[0]===show.id?prior[1].seat:member.preferredSeat||'');
  const own=prior?.[0]===show.id?prior[1].seat:null;
  const unavailable=new Set([...occupied,...locked]);
  if(own)unavailable.delete(own);
  const taken=s=>unavailable.has(s);
  function save(release){
    const destination=when.format(showTime(show))+' · posto '+(release?own:seat);
    const origin=prior&&!release?'Dal posto '+prior[1].seat+' del '+when.format(prior[1].dateMs)+' → ':'';
    const action=release?'Libera posto':prior?'Sposta posto':'Assegna posto';
    confirm({title:action+'?',confirmLabel:action,destructive:release,detail:label(member)+' · '+show.titolo+' · '+origin+destination,success:release?'Posto liberato':prior?'Posto spostato':'Posto assegnato',run:()=>invoke('adminAssignSubscriber',{id:member.id,showId:show.id,seat,release,previousShowId:prior?.[0]||'',previousSeat:prior?.[1].seat||''})});
  }
  return <section className="ma-member-form"><h3 tabIndex={-1} ref={heading}>{label(member)}</h3><p>{show.titolo} · {when.format(showTime(show))}</p>
    {prior&&prior[0]!==show.id&&<p>Il posto {prior[1].seat} del {when.format(prior[1].dateMs)} verrà liberato solo alla conferma dello spostamento.</p>}
    <SeatSurface value={seat} unavailable={unavailable} onChange={s=>{if(ready)setSeat(s);}}
      adminMap={{admin:true,occupiedSeatEntries,adminSeatStates,reservedSeats:occupied,lockedSeats:locked}}/>
    <p>{seat?(taken(seat)?'Il posto '+seat+' è indisponibile. Scegli una poltrona libera.':'Posto scelto: '+seat):'Tocca una poltrona libera.'}</p>
    <div className="ma-member-actions"><button disabled={!ready||!member.active||!seat||taken(seat)||seat===own} onClick={()=>save(false)}>{prior?'Conferma spostamento':'Conferma posto'}</button>
    {own&&<button disabled={!ready} onClick={()=>save(true)}>Libera posto {own}</button>}<button onClick={onClose}>Chiudi</button></div>
  </section>;
}

function BulkSeatList({active,plans,seatFor,setOverrides,ready}) {
  const [rooms,setRooms]=useState(null);
  const [query,setQuery]=useState('');
  const ids=JSON.stringify(plans.map(plan=>plan.date.id));
  useEffect(()=>{
    // Share one availability subscription across the entire open list.
    return watchRows('showAvailability',rows=>{
      setRooms(new Map(rows.map(row=>[row.id,new Set([
        ...(row.reservedSeats||[]), ...(row.blockedSeats||[]), ...(row.lockedSeats||[]), ...(row.subscriberSeats||[]),
      ])])));
    },()=>setRooms(false),{ids:JSON.parse(ids)});
  },[ids]);
  if(rooms===null)return <p role="status">Controllo i posti liberi…</p>;
  if(!rooms || plans.some(plan=>!rooms.has(plan.date.id)))return <p role="alert">Disponibilità non aggiornata. Chiudi e riapri la scelta posti.</p>;

  const dates=plans.map(({date,batch,duplicates,pending})=>({
    members:new Set(pending.map(m=>m.id)),
    occupied:rooms.get(date.id),
    choices:new Set(batch.map(m=>m.seat)),
    duplicates,
  }));
  function unavailableFor(member){
    const unavailable=new Set();
    for(const date of dates){
      if(!date.members.has(member.id))continue;
      for(const seat of date.occupied)unavailable.add(seat);
      for(const seat of date.choices){
        if(seat!==seatFor(member)||date.duplicates.has(seat))unavailable.add(seat);
      }
    }
    return unavailable;
  }
  const filter=query.trim().toLocaleLowerCase('it');
  const list=active.filter(m=>dates.some(date=>date.members.has(m.id))&&label(m).toLocaleLowerCase('it').includes(filter))
    .map(m=>{
      const seat=seatFor(m);
      const conflict=seat && dates.some(date=>date.members.has(m.id)&&(date.occupied.has(seat)||date.duplicates.has(seat)));
      return {m,seat,conflict};
    }).sort((a,b)=>Number(!!a.m.preferredSeat)-Number(!!b.m.preferredSeat));
  return <>
    <p>La scelta vale solo per le date selezionate, senza cambiare il posto abituale.</p>
    {active.length>8&&<input type="search" aria-label="Filtra gli abbonati da assegnare" placeholder="Cerca abbonato" value={query} onChange={event=>setQuery(event.target.value)}/>}
    <div className="ms-person-list">
      {!list.length&&<p>Nessun abbonato da assegnare.</p>}
      {list.map(({m,seat,conflict})=><div key={m.id} className="ms-person">
        <div><strong>{label(m)}</strong>
          {conflict ? <p role="alert">Posto non disponibile</p> : !seat && <p>Escluso da questa assegnazione</p>}
        </div>
        <SubscriberSeatPicker title={label(m)} note="Un posto per tutte le date da assegnare."
          value={seat} disabled={!ready} unavailable={()=>unavailableFor(m)}
          onChange={value=>setOverrides(previous=>({...previous,[m.id]:value}))}/>
      </div>)}
    </div>
  </>;
}

function BulkAssignment({members,shows,currentId,confirm,onClose,ready}) {
  const heading=useFormHeading();
  const [picked,setPicked]=useState([currentId]);
  const [overrides,setOverrides]=useState({});
  const [choosingSeats,setChoosingSeats]=useState(false);
  const active=members.filter(m=>m.active);
  const groups=new Map();
  for(const date of shows){
    if(showTime(date)<=Date.now() || date.seatMapKey!==layout.id)continue;
    const key=series(date);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(date);
  }
  const choices=[...groups].map(([key,dates])=>{
    const chosen=dates.find(s=>picked.includes(s.id));
    return {key,dates,chosen,date:chosen||dates[0]};
  });
  const selected=choices.filter(c=>c.chosen);
  const seatFor=m=>overrides[m.id]??m.preferredSeat??'';
  const plans=selected.map(({key,date})=>{
    const pending=active.filter(m=>!assigned(m,date));
    const seats=new Set(),duplicates=new Set();
    for(const m of pending){
      const seat=seatFor(m);
      if(seat && seats.has(seat))duplicates.add(seat);
      seats.add(seat);
    }
    const batch=pending.filter(m=>seatFor(m)).map(m=>({id:m.id,seat:seatFor(m),preferredSeat:m.preferredSeat||''}));
    return {date,key,batch,duplicates,pending,missing:pending.length-batch.length};
  });
  const missing=new Set(plans.flatMap(p=>p.pending.filter(m=>!seatFor(m)).map(m=>m.id))).size;
  const count=plans.reduce((n,p)=>n+p.batch.length,0);
  const skipped=plans.reduce((n,p)=>n+p.missing,0);
  const duplicates=[...new Set(plans.flatMap(p=>[...p.duplicates]))];
  const titleOf=date=>date.titolo+' · '+when.format(showTime(date));
  function change(dates,id){
    setPicked(previous=>[...previous.filter(value=>!dates.some(date=>date.id===value)),...(id?[id]:[])]);
  }
  function review(){
    const detail=plans.map(p=>titleOf(p.date)+' · '+(p.batch.length===1?'1 nuovo posto':p.batch.length+' nuovi posti'));
    if(skipped)detail.push('Senza posto da assegnare: '+skipped);
    confirm({title:'Assegnare '+count+(count===1?' posto?':' posti?'),confirmLabel:'Assegna posti',
      detail:detail.join('\n\n'),success:'Assegnazione completata',
      run:async progress=>{
        const labels=new Map(active.map(m=>[m.id,label(m)]));
        const issues=[];
        let added=0,existing=0;
        for(const {date,key,batch} of plans){
          for(let offset=0;offset<batch.length;offset+=100){
            const part=batch.slice(offset,offset+100);
            progress(date.titolo+' · '+(added+existing)+' di '+count+' posti');
            try{
              const response=await invoke('adminAssignSubscriber',{
                showId:date.id,expectedSeries:key,expectedDateMs:showTime(date),batch:part,
              });
              added+=response.added;
              existing+=response.existing;
              for(const {id,reason} of response.skipped){
                issues.push(titleOf(date)+' · '+labels.get(id)+' · '+part.find(m=>m.id===id).seat+' · '+reason);
              }
            }catch(error){
              issues.push(titleOf(date)+' · '+(error.message||'Verifica la connessione.'));
              return {warning:true,summary:['Nuovi posti confermati: '+added,...issues,'Operazione interrotta. Puoi riprovare senza duplicare i posti.'].join('\n')};
            }
          }
        }
        if(skipped)issues.push('Senza posto da assegnare: '+skipped);
        return {warning:issues.length>0,summary:['Nuovi posti assegnati: '+added,existing?'Già assegnati: '+existing:'',...issues].filter(Boolean).join('\n')};
      }});
  }
  return <section className="ma-bulk">
    <div className="ma-bulk-head">
      <h3 ref={heading} tabIndex={-1}>A quali spettacoli?</h3>
      <button type="button" onClick={onClose}>Chiudi</button>
    </div>
    {!choices.length ? <p>Non ci sono date future con la piantina ufficiale.</p> : <>
      <p>Un posto per abbonato attivo, una replica per titolo. Restano validi i posti già assegnati.</p>
      <div className="ma-bulk-head">
        <button type="button" onClick={()=>setPicked(selected.length===choices.length?[]:choices.map(c=>c.date.id))}>
          {selected.length===choices.length?'Deseleziona tutti':'Tutti gli spettacoli'}
        </button>
        <span>{selected.length} di {choices.length} selezionati</span>
      </div>
      {choices.map(({key,dates,chosen,date})=>
        <div className="ma-bulk-show" key={key} data-selected={!!chosen}>
          <label><input type="checkbox" checked={!!chosen} onChange={event=>change(dates,event.target.checked?date.id:'')}/>
            <span><strong>{date.titolo}</strong><small>{dates.length>1 ? dates.length+' repliche' : when.format(showTime(date))}{dates.length===1&&date.attivo===false?' · Non pubblicato':''}</small></span>
          </label>
          {dates.length>1&&<select aria-label={'Replica di '+date.titolo} value={chosen?.id||''} onChange={event=>change(dates,event.target.value)}>
            <option value="">Scegli replica</option>
            {dates.map(s=><option key={s.id} value={s.id}>{when.format(showTime(s))}{s.attivo===false?' · Non pubblicato':''}</option>)}
          </select>}
        </div>)}
      {!!plans.length&&<details className="ma-bulk-missing" onToggle={event=>setChoosingSeats(event.currentTarget.open)}>
        <summary>Scegli o cambia i posti{missing>0?' · '+missing+' senza posto':''}</summary>
        {choosingSeats&&<BulkSeatList key={JSON.stringify(plans.map(p=>p.date.id))}
          {...{active,plans,seatFor,setOverrides,ready}}/>}
      </details>}
      {!!duplicates.length&&<p role="alert">Apri «Scegli o cambia i posti» e correggi i doppioni per {duplicates.join(', ')}.</p>}
      <div className="ma-bulk-head">
        <span aria-live="polite">{count===1?'1 nuovo posto':count+' nuovi posti'}{skipped>0?' · '+skipped+' senza posto':''}</span>
        <button className="ma-bulk-primary" disabled={!ready||!count||duplicates.length>0} onClick={review}>Rivedi e conferma</button>
      </div>
    </>}
  </section>;
}

export default function SubscriberPanel({show,shows,connected,occupied,occupiedSeatEntries,subscriberSeats,adminSeatStates,locked,ready}){
  const [members,setMembers]=useState([]),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
  const [query,setQuery]=useState(''),[editor,setEditor]=useState(null),[activeId,setActiveId]=useState(''), [modal,setModal]=useState(null);
  useEffect(()=>watchRows('subscribers',rows=>{setMembers(rows.sort((a,b)=>label(a).localeCompare(label(b),'it')));setLoaded(true);setError('');},()=>{setError('Elenco non disponibile. Verifica la connessione.');setLoaded(false);}),[]);
  useEffect(()=>{setActiveId('');},[show?.id]);
  const member=members.find(m=>m.id===activeId);
  const [bulk,setBulk]=useState(false);
  const visible=members.filter(m=>label(m).toLocaleLowerCase('it').includes(query.trim().toLocaleLowerCase('it')));
  const working=useRef(false);
  function close(){setBulk(false);setEditor(null);setActiveId('');}
  function confirm(action){setModal({destructive:false,...action,phase:'confirm'});}
  async function perform(){
    if(!modal||modal.phase!=='confirm'||working.current)return;
    working.current=true;
    setModal({...modal,phase:'pending',title:'Operazione in corso…'});
    try{
      const result=await modal.run(detail=>setModal(previous=>({...previous,detail})));
      if(result?.warning){
        setModal({phase:'error',title:'Assegnazioni da controllare',detail:result.summary});
        return;
      }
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
  return <section className="sa-panel ma-members">
    {modal&&<AdminSaveModal state={modal} onConfirm={perform} onClose={()=>setModal(null)}/>}
    <header>
      <div><h2>Abbonati {loaded&&'('+members.length+')'}</h2>
        {show&&<p>{subscriberSeats.size} posti assegnati per questa data</p>}
      </div>
      <div className="ma-member-actions">
        <button onClick={()=>{close();setEditor('new');}}>Nuovo abbonato</button>
        <button className="ma-bulk-primary" disabled={!loaded||!members.some(m=>m.active)}
          onClick={()=>{close();setBulk(true);}}>Assegna agli spettacoli</button>
      </div>
    </header>
    {bulk&&<BulkAssignment members={members} shows={shows} currentId={show?.id} ready={loaded&&connected}
      onClose={close} confirm={confirm}/>}
    {editor&&<ProfileForm key={editor.id||'new'} member={editor==='new'?null:editor} members={members} onClose={close} confirm={confirm} onRemove={remove}/>}
    {error&&<p role="alert">{error}</p>}
    {!show && <p>Seleziona uno spettacolo per assegnare i posti.</p>}
    {member&&show&&<Allocation occupiedSeatEntries={occupiedSeatEntries} key={show.id+member.id} member={member} show={show} occupied={occupied} locked={locked} adminSeatStates={adminSeatStates} ready={ready&&loaded} onClose={close} confirm={confirm}/>}
    <label>Cerca abbonato<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cognome o nome"/></label>
    {!loaded&&!error&&<p>Caricamento abbonati…</p>}{loaded&&!visible.length&&<p>{members.length?'Nessun abbonato trovato.':'Nessun abbonato registrato.'}</p>}
    <ul>{visible.map(m=>{const a=show&&assigned(m,show);return <li key={m.id}><div><strong>{label(m)}</strong><p>{!m.active?'Sospeso · ':''}{a?<><Star size={14}/> Posto {a[1].seat} · {when.format(a[1].dateMs)}</>:m.preferredSeat?'Posto abituale '+m.preferredSeat:'Senza posto abituale'}</p></div><div className="ma-member-actions"><button disabled={!show||!ready||(!m.active&&!a)} onClick={()=>{close();setActiveId(m.id);}}>{a?(a[0]===show.id?'Gestisci posto':'Sposta su questa replica'):'Assegna posto'}</button><button onClick={()=>{close();setEditor(m);}}>Gestisci scheda</button></div></li>;})}</ul>
  </section>;
}
