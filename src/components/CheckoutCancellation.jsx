import {useEffect,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {invoke} from '../lib/backend';

export default function CheckoutCancellation(){
  const location=useLocation(),navigate=useNavigate();
  const lockId=new URLSearchParams(location.search).get('checkout_cancel');
  const [state,setState]=useState(''),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!lockId)return;
    let active=true;setState('loading');
    invoke('cancelCheckout',{lockId}).then(result=>{
      if(!active)return;
      if(result.status==='completed'&&result.sessionId){navigate('/success?session_id='+encodeURIComponent(result.sessionId),{replace:true});return;}
      setState(result.status==='expired'?'done':'pending');
      if(result.status==='expired'){
        const params=new URLSearchParams(location.search);params.delete('checkout_cancel');
        navigate(location.pathname+(params.size?'?'+params:''),{replace:true});
      }
    }).catch(()=>{if(active)setState('error');});
    return()=>{active=false;};
  },[lockId,retry]);
  if(!state)return null;
  return <aside role="status" aria-live="polite" style={{position:'fixed',bottom:18,left:'50%',transform:'translateX(-50%)',width:'min(92vw,540px)',zIndex:10000,padding:'18px 22px',borderRadius:18,background:'#211519',color:'#fff4e5',border:'1px solid #b8796d',boxShadow:'0 12px 40px #0008'}}>
    <strong>{state==='loading'?'Chiusura del pagamento…':state==='done'?'Acquisto annullato. Posti nuovamente disponibili.':state==='pending'?'Pagamento ancora in verifica.':'Non riesco a verificare l’annullamento.'}</strong>
    {(state==='error'||state==='pending')&&<p style={{margin:'8px 0'}}>I posti restano protetti finché Stripe non conferma la chiusura. <button type="button" onClick={()=>setRetry(n=>n+1)} style={{padding:10,textDecoration:'underline'}}>Riprova</button></p>}
    {state==='done'&&<button type="button" onClick={()=>setState('')} aria-label="Chiudi conferma" style={{marginLeft:14,padding:8}}>Chiudi</button>}
  </aside>;
}
