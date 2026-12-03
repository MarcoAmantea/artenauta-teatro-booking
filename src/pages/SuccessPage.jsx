import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { invoke } from '../lib/backend';
import bookingPolicy from '../../functions/booking-policy.json';

export default function SuccessPage() {
  const [params] = useSearchParams();
  const cashId = params.get('cash_booking');
  return cashId ? <CashReceipt bookingId={cashId} /> : <OnlineReceipt sessionId={params.get('session_id')} />;
}

function OnlineReceipt({sessionId}) {
  const [status,setStatus] = useState('pending');
  const [error,setError] = useState('');
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    if (!sessionId) return;
    let stopped=false, timer, count=0;
    setStatus('pending'); setError('');
    const check=async () => {
      try {
        const result=await invoke('checkout-status',{sessionId});
        if(stopped) return;
        setStatus(result.status);
        if(result.status !== 'pending') return;
      } catch { if(!stopped) setError('Verifica temporaneamente non disponibile.'); }
      if(!stopped && ++count<10) timer=setTimeout(check,5000);
      else if(!stopped) setError('La conferma sta richiedendo più tempo. Conserva il riferimento e contatta il teatro prima di ripetere il pagamento.');
    };
    check();
    return () => {stopped=true;clearTimeout(timer);};
  },[sessionId,attempt]);
  const confirmed=status==='confirmed';
  return <section className="min-h-[80vh] flex items-center justify-center px-4">
    <div className="max-w-lg w-full rounded-3xl border border-neutral-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-2xl font-black">{!sessionId ? 'Riferimento mancante' : confirmed ? 'Prenotazione confermata' : status==='expired' ? 'Checkout scaduto' : 'Verifica della prenotazione'}</h1>
      <p className="mt-4 text-neutral-600" role="status">{confirmed ? 'Il pagamento è stato verificato e i posti sono registrati. Conserva questo riferimento.' : status==='expired' ? 'Questa sessione di pagamento è scaduta.' : 'La prenotazione sarà confermata dopo la verifica del pagamento.'}</p>
      {error && <p className="mt-4 text-red-700" role="alert">{error}</p>}
      {sessionId && <p className="mt-5 break-all rounded-xl bg-neutral-50 p-4 text-sm">{sessionId}</p>}
      {sessionId && !confirmed && <button className="mt-5 rounded-full border px-5 py-3" onClick={()=>setAttempt(v=>v+1)}>Verifica di nuovo</button>}
      <Link className="mt-5 block rounded-full bg-red-600 px-6 py-3 font-bold text-white" to="/home">Torna alla home</Link>
    </div>
  </section>;
}

function CashReceipt({bookingId}) {
  const [receipt,setReceipt]=useState(null);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let stopped=false;
    setError('');setReceipt(null);
    invoke('cash-status',{bookingId}).then(result=>{if(!stopped)setReceipt(result);}).catch(()=>{if(!stopped)setError('Non riusciamo a recuperare la conferma. Conserva il riferimento e riprova.');});
    return ()=>{stopped=true;};
  },[bookingId,attempt]);
  const confirmed=receipt?.status==='confirmed';
  return <section className="px-4"><div className="sa-cash-receipt">
    <h1>{confirmed?'Prenotazione confermata':receipt?.status==='not_found'?'Prenotazione non trovata':'Verifica della prenotazione'}</h1>
    {!receipt && !error && <p role="status">Stiamo recuperando i tuoi posti…</p>}
    {error && <p role="alert">{error}</p>}
    {confirmed && <>
      <p>I tuoi posti sono riservati. Pagherai in cassa al teatro.</p>
      <dl><dt>Spettacolo</dt><dd>{receipt.showTitle}</dd>
        <dt>Data e ora</dt><dd>{new Date(receipt.showDateTime).toLocaleString('it-IT',{timeZone:'Europe/Rome',dateStyle:'full',timeStyle:'short'})}</dd>
        <dt>Posti</dt><dd>{receipt.seats.join(', ')}</dd>
        {receipt.ticketGroups?.some(group=>group.label!=='Intero') && <>
          <dt>Tariffe</dt><dd>{receipt.ticketGroups.map(group=>(
            <div key={group.label}>{group.label} · {group.seats.join(', ')}</div>
          ))}</dd>
        </>}
        <dt>Da pagare in cassa</dt><dd>{new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(receipt.amountTotal/100)}</dd></dl>
      <p className="sa-receipt-warning">Puoi disdire fino a {bookingPolicy.cancellationNoticeHours} ore prima dello spettacolo.</p>
      <p>{receipt.emailStatus==='sent'?'La conferma è stata inviata al tuo indirizzo email.':'La prenotazione è confermata; l’invio della tua email non risulta ancora completato. Conserva questo riepilogo.'}</p>
    </>}
    {receipt?.status==='not_found' && <p>Contatta il teatro con il riferimento riportato qui sotto.</p>}
    <dl><dt>Riferimento prenotazione</dt><dd>{bookingId}</dd></dl>
    {error && <button className="sa-button" onClick={()=>setAttempt(v=>v+1)}>Riprova la verifica</button>}
    <Link className="sa-button" to="/home">Torna agli spettacoli</Link>
  </div></section>;
}
