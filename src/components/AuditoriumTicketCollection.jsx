import {useEffect,useState} from 'react';
import {invoke,setSeatPayment} from '../lib/backend';
import {isAuditorium} from '../lib/venues.mjs';
import './auditorium-ticket.css';
export default function AuditoriumTicketCollection({booking,seat,show,showPayment=true}){
 const recorded=booking?.ticketCollectedSeats?.[String(seat)]===true,recordedStatus=booking.displayStatus||booking.status;
 const [status,setStatus]=useState(recordedStatus);
 useEffect(()=>setStatus(recordedStatus),[recordedStatus,booking?.id,seat]);
 const online=status==='paid',credit=!!(booking.displayAccredito||booking.accredito);
 const [collected,setCollected]=useState(recorded),[busy,setBusy]=useState(''),[error,setError]=useState('');
 useEffect(()=>{setCollected(recorded);setError('');},[recorded,booking?.id,seat]);
 async function save(kind,next){setBusy(kind);setError('');try{if(kind==='pickup'){await invoke('adminSetTicketCollected',{id:booking.id,seat:String(seat),collected:next});setCollected(next);}else {await setSeatPayment(booking.id,String(seat),next?'manual_paid':'manual_unpaid');setStatus(next?'manual_paid':'manual_unpaid');}}catch{setError('Modifica non salvata. Riprova.');}finally{setBusy('');}}
 if(!isAuditorium(show))return null;
 return <div className="sa-ticket-controls" onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
 {showPayment&&<label className="sa-status-toggle"><input type="checkbox" role="switch" checked={status==='manual_paid'} disabled={!!busy||online||credit} onChange={e=>save('payment',e.target.checked)}/><span className="sa-toggle-track" aria-hidden="true"/><span><strong>Pagato al botteghino</strong><small>{busy==='payment'?'Salvataggio…':credit?'Accredito · nessun pagamento dovuto':online?'Già pagato online':status==='manual_paid'?'Pagamento registrato':'Da pagare'}</small></span></label>}
 {isAuditorium(show)&&<label className="sa-status-toggle sa-pickup-toggle"><input type="checkbox" role="switch" checked={collected} disabled={!!busy} onChange={e=>save('pickup',e.target.checked)}/><span className="sa-toggle-track" aria-hidden="true"/><span><strong>Biglietto ritirato</strong><small>{busy==='pickup'?'Salvataggio…':collected?'Consegnato':'Non ancora ritirato'}</small></span></label>}
 {error&&<p role="alert">{error}</p>}</div>;
}
