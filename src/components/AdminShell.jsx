import { useEffect, useRef, useState } from 'react';
import {
  Archive, ArrowUpRight, Bell, BookUser, CalendarCheck, CalendarDays, CreditCard,
  FileText, LayoutDashboard, LogOut, Menu, MessageSquare, Settings, Star, Ticket, Users, X
} from 'lucide-react';

const groups = [
  [
    ['overview', 'Riepilogo', LayoutDashboard],
    ['map', 'Nuova prenotazione', Ticket],
    ['bookings', 'Spettatori', Users],
    ['payments', 'Pagamenti', CreditCard],
    ['attendance', 'Presenze', CalendarCheck],
  ],
  [
    ['events', 'Spettacoli', CalendarDays],
    ['subscribers', 'Abbonati', Star],
    ['sms', 'Messaggi', MessageSquare],
    ['documents', 'Documenti', FileText],
    ['archive', 'Archivio', Archive],
    ['database', 'Rubrica', BookUser],
  ],
  [['settings', 'Impostazioni', Settings]],
];
export const adminSections = groups.flat();
const shortcuts = {overview:'Riepilogo', map:'Prenota', bookings:'Spettatori', payments:'Pagamenti'};

export function AdminShell({activeTab,onNavigate,logout,children,notifications=[],connection,venue}) {
  const [panel,setPanel]=useState('');
  const [read,setRead]=useState(0);
  const dialog=useRef(null);
  const heading=useRef(null);
  const unread=Math.max(0,notifications.length-read);
  const title=adminSections.find(s=>s[0]===activeTab)?.[1];
  useEffect(()=>{
    if(panel) dialog.current?.showModal();
    else dialog.current?.close();
  },[panel]);
  useEffect(()=>{
    heading.current?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
  },[activeTab]);
  function navigate(key) {
    setPanel('');
    onNavigate(key);
  }
  const link=([key,label,Icon],mobile=false)=>(
    <button type="button" key={key} aria-current={activeTab===key?'page':undefined} onClick={()=>navigate(key)}>
      <Icon size={mobile?21:18} aria-hidden="true"/>{mobile?shortcuts[key]:label}
    </button>
  );
  const menu=(
    <>
      <nav className="at-menu" aria-label="Sezioni">
        {groups.map(group=><div key={group[0][0]}>{group.map(item=>link(item))}</div>)}
      </nav>
      <div className="at-account">
        <a href="/" target="_blank" rel="noopener noreferrer">Vai al sito <ArrowUpRight size={17}/></a>
        <button type="button" onClick={logout}><LogOut size={17}/> Esci</button>
      </div>
    </>
  );
  return <div className="sa-admin at-desk">
    <aside className="at-rail">
      <img src="/scena/logo-360w.webp" alt={venue.name} width="104" height="62"/>
      {menu}
    </aside>
    <div className="at-work">
      <header className="at-head">
        <div>
          <span>{venue.city}</span>
          <h1 ref={heading} tabIndex={-1}>{title}</h1>
        </div>
        <div className="at-tools">
          <span className="at-status" data-status={connection} role="status">
            {connection==='live'?'Aggiornato':connection==='loading'?'Caricamento…':'Verifica connessione'}
          </span>
          <button type="button" className="at-icon" aria-label={'Notifiche, '+unread+' non lette'} onClick={()=>setPanel('notifications')}>
            <Bell size={20}/>{unread>0&&<b>{unread}</b>}
          </button>
        </div>
      </header>
      {children}
      <footer className="at-foot"><a href="https://marcoamantea.it" target="_blank" rel="noopener noreferrer">Marco Amantea · Web Developer ↗</a></footer>
    </div>
    <nav className="at-dock" aria-label="Navigazione mobile">
      {adminSections.filter(([key])=>shortcuts[key]).map(item=>link(item,true))}
      <button type="button" aria-haspopup="dialog" data-active={!shortcuts[activeTab]} onClick={()=>setPanel('menu')}>
        <Menu size={21}/>Menu
      </button>
    </nav>
    <dialog ref={dialog} className="at-dialog" aria-labelledby="admin-dialog-title" onCancel={()=>setPanel('')} onClose={()=>setPanel('')}>
      <div className="at-row">
        <h2 id="admin-dialog-title">{panel==='menu'?'Menu':'Notifiche'}</h2>
        <button type="button" className="at-icon" aria-label="Chiudi" onClick={()=>setPanel('')}><X size={20}/></button>
      </div>
      {panel==='menu'?menu:<>
        {unread>0&&<button type="button" className="at-link" onClick={()=>setRead(notifications.length)}>Segna tutte come lette</button>}
        {notifications.length?[...notifications].reverse().map(n=><div className="sa-notice" key={n.id}><div><strong>{n.title}</strong><p>{n.text}</p><small>{n.time}</small></div></div>):<p className="at-empty">Nessuna notifica</p>}
      </>}
    </dialog>
  </div>;
}
