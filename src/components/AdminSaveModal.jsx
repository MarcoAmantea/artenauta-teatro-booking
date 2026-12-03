import {useEffect,useId,useRef} from 'react';
import {createPortal} from 'react-dom';
import {Check,AlertCircle,Theater,Trash2} from 'lucide-react';
export default function AdminSaveModal({state,onClose,onTickets,onConfirm}){
 const dialog=useRef(null),button=useRef(null),title=useId();
 useEffect(()=>{const el=dialog.current;if(!el)return;const previous=document.activeElement;el.showModal();const overflow=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{el.close();document.body.style.overflow=overflow;if(previous?.isConnected)previous.focus({preventScroll:true});};},[]);
 useEffect(()=>{if(state.phase!=='pending')button.current?.focus();},[state.phase]);
 const pending=state.phase==='pending',error=state.phase==='error',confirm=state.phase==='confirm';
 return createPortal(<dialog ref={dialog} className="ma-save-modal" aria-labelledby={title} aria-describedby={title+'-detail'} onCancel={e=>{e.preventDefault();if(!pending)onClose();}}><div className={'ma-save-symbol '+(pending?'is-loading':error||(confirm&&state.destructive!==false)?'is-error':'is-success')} aria-hidden="true">{pending?<Theater size={36}/>:error?<AlertCircle size={36}/>:confirm?(state.destructive===false?<Theater size={34}/>:<Trash2 size={34}/>):<Check size={40}/>}</div><div role={error?'alert':'status'} aria-live="polite"><p className="ma-save-eyebrow">ARTENAUTA TEATRO · BOTTEGHINO</p><h2 id={title}>{state.title}</h2><p id={title+'-detail'} className="ma-save-detail">{state.detail}</p>{pending&&<div className="ma-save-progress" aria-hidden="true"><span/></div>}</div>{!pending&&<div className={"ma-save-actions "+(confirm?"is-confirm":"")}>{onTickets&&!error&&<button type="button" onClick={onTickets}>Apri i biglietti</button>}<button ref={button} type="button" onClick={onClose}>{confirm?'Annulla':error?'Torna ai dati':'Perfetto'}</button>{confirm&&<button type="button" className={state.destructive===false?'ma-action-confirm':'ma-delete-confirm'} onClick={onConfirm}>{state.confirmLabel||'Elimina spettacolo'}</button>}</div>}</dialog>,document.body);
}

