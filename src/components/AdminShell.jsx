import { useEffect, useRef, useState } from 'react';
import { Archive, ArrowLeftRight, Database, FileText, Bell, CalendarCheck, CalendarDays, Star, CreditCard, LayoutDashboard, LogOut, Menu, MessageSquare, Theater, Ticket, Settings, Users, X, ArrowUpRight } from 'lucide-react';
export const adminSections = [
  ['overview','Riepilogo',LayoutDashboard], ['map','Aggiungi spettatore',Theater],
  ['bookings','Spettatori',Users], ['attendance','Presenze',CalendarCheck], ['subscribers','Abbonati',Star], ['events','Spettacoli',CalendarDays],
  ['documents','Documenti',FileText], ['archive','Archivio',Archive], ['database','Database',Database], ['payments','Pagamenti',CreditCard], ['sms','Messaggi',MessageSquare], ['settings','Impostazioni',Settings],
];
const descriptions = {
  subscribers:'Gestisci le schede e assegna i posti per ogni replica.',
  settings:'Aggiorna la locandina della rassegna e i destinatari delle notifiche.',
  database:'Tutti gli spettatori, in un unico PDF aggiornato al download.',
  archive:'Controlla incassi e ritiri, scarica i PDF o completa le registrazioni delle date passate.',
  documents:'Scarica elenco spettatori e piantina in PDF.',
  overview:'Scegli uno spettacolo e controlla posti, prenotazioni e incassi.',
  map:'Scegli i posti, compila i dati e conferma la prenotazione.',
  tickets:'Biglietti già compilati: cerca lo spettatore, scarica il PDF o aprilo per stamparlo.',
  bookings:'Cerca uno spettatore e gestisci la sua prenotazione.',
  attendance:'Invia le richieste di presenza e trova gli spettatori da chiamare.',
  events:'Gestisci le date degli spettacoli e aggiungi nuove repliche.',
  payments:'Controlla gli incassi e i pagamenti ancora da registrare.',
  sms:'Prepara un messaggio per gli spettatori dello spettacolo scelto.',
};
export function AdminShell({activeTab,onNavigate,logout,children,notifications=[],connection ,venue}) {
  const [panel,setPanel]=useState('');
  const [read,setRead]=useState(0);
  const dialog=useRef(null);
  const heading=useRef(null);
  const first=useRef(true);
  const unread=Math.max(0,notifications.length-read);
  const title=adminSections.find(s=>s[0]===activeTab)?.[1] || 'Riepilogo';
  useEffect(()=>{
    if(panel) dialog.current?.showModal();
    else dialog.current?.close();
  },[panel]);
  useEffect(()=>{
    if(first.current){first.current=false;return;}
    heading.current?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
  },[activeTab]);
  const navigate=key=>{setPanel('');onNavigate(key);};
  const links=()=>adminSections.map(([key,label,Icon])=><button type="button" key={key} className={activeTab===key?'is-active':''} aria-current={activeTab===key?'page':undefined} onClick={()=>navigate(key)}><Icon size={21}/><span>{label}</span></button>);
  return <div className="sa-admin">
    <aside className="sa-sidebar">
      <div className="sa-nav-caption">GESTISCI IL TEATRO</div>
      <nav aria-label="Navigazione amministrazione">{links()}</nav>
      <div className="sa-sidebar-bottom"><a className="sa-site-link" href="/">Vai al sito <ArrowUpRight size={18}/></a><button onClick={logout}><LogOut size={19}/>Esci dall’account</button></div>
    </aside>
    <div className="sa-workspace">
      <header className={"sa-topbar ma-venue-topbar "+venue.id}><div className="ma-admin-identity"><img src={venue.logo} alt={venue.name}/><div><small>STAI GESTENDO</small><strong>{venue.city}</strong></div></div><span className={'sa-connection '+(connection==='live'?'is-live':'')} role="status"><i/>{connection==='live'?'Dati aggiornati':connection==='loading'?'Caricamento dati…':'Verifica la connessione'}</span><div className="ma-admin-account"><button type="button" className="ma-logout-visible" onClick={logout}><LogOut size={16}/><span>Esci dall’account</span></button><button className="sa-icon-button" aria-label={'Notifiche, '+unread+' non lette'} onClick={()=>setPanel('notifications')}><Bell size={22}/>{unread>0&&<b>{unread}</b>}</button></div></header>
      <main className="sa-main"><div className="sa-page-heading"><div><div className="sa-eyebrow">AMMINISTRAZIONE</div><h1 ref={heading} tabIndex={-1}>{title}<span>.</span></h1><p>{descriptions[activeTab]}</p></div><span className="sa-today">{new Date().toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Rome'})}</span></div>{children}<footer className="sa-footer">Artenauta Teatro · Teatro Comunale Diana <a href="https://marcoamantea.it" target="_blank" rel="noopener noreferrer">Realizzato da Marco Amantea · Web Developer ↗</a></footer></main>
    </div>
    <nav className="sa-mobile-nav" aria-label="Navigazione mobile">
      {adminSections.filter(([key])=>['map','bookings','documents'].includes(key)).map(([key,label,Icon])=><button key={key} aria-current={activeTab===key?'page':undefined} className={activeTab===key?'is-active':''} onClick={()=>navigate(key)}><Icon size={22}/><span>{key==='map'?'Aggiungi':label}</span></button>)}
      <button aria-haspopup="dialog" className={['overview','events','attendance','documents','archive','database','payments','sms','settings'].includes(activeTab)?'is-active':''} onClick={()=>setPanel('menu')}><Menu size={22}/><span>Menu</span></button>
    </nav>
    <dialog ref={dialog} className="sa-admin-dialog" aria-labelledby="admin-dialog-title" onCancel={()=>setPanel('')} onClose={()=>setPanel('')}>
      <div className="sa-panel-heading"><h2 id="admin-dialog-title">{panel==='menu'?'Tutte le sezioni':'Notifiche'}</h2><button className="sa-icon-button" aria-label="Chiudi" onClick={()=>setPanel('')}><X size={22}/></button></div>
      {panel==='menu'?<><nav className="sa-menu-grid" aria-label="Tutte le sezioni">{links()}</nav><a className="sa-site-link" href="/">Vai al sito <ArrowUpRight size={18}/></a><button className="sa-logout" onClick={logout}><LogOut size={18}/>Esci dall’account</button></>:<>
        <button className="sa-text-button" onClick={()=>setRead(notifications.length)}>Segna tutte come lette</button>
        {notifications.length?[...notifications].reverse().map(n=><div className="sa-notice" key={n.id}><div><strong>{n.title}</strong><p>{n.text}</p><small>{n.time}</small></div></div>):<p className="sa-empty">Nessuna nuova notifica.</p>}
      </>}
    </dialog>
  </div>;
}
