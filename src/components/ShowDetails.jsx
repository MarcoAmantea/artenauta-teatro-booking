import { useEffect, useRef, useState } from 'react';
import { ArrowRight, X, Theater } from 'lucide-react';
import { programmeLink } from '../lib/showProgrammeLink';
import './show-details.css';

export default function ShowDetails({show,onClose,onDates}) {
  const dialog=useRef(null);
  const programme=programmeLink(show.id);
  const [imageFailed,setImageFailed]=useState(false);
  const text=value=>Array.isArray(value)?value.join(', '):typeof value==='string'?value.trim():'';
  const plot=text(show.descrizione),director=text(show.regista),cast=text(show.attori);
  useEffect(()=>{
    const node=dialog.current, previous=document.activeElement;
    const overflow=document.body.style.overflow;
    node.showModal();document.body.style.overflow='hidden';
    return ()=>{node.close();document.body.style.overflow=overflow;if(previous?.isConnected)previous.focus({preventScroll:true});};
  },[]);
  return <dialog ref={dialog} className="sa-show-dialog" aria-labelledby="show-details-title" onCancel={onClose} onClick={event=>{if(event.target===dialog.current){const r=dialog.current.getBoundingClientRect();if(event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)onClose();}}}>
    <div className="sa-show-dialog-top"><span>LO SPETTACOLO</span><button type="button" autoFocus onClick={onClose} aria-label="Chiudi dettagli"><X size={24}/></button></div>
    <div className="sa-show-dialog-scroll">
      <header className="sa-show-dialog-heading">
        <div className="sa-show-dialog-poster">{show.locandinaUrl && !imageFailed?<img src={show.locandinaUrl} alt={'Locandina di '+show.titolo} onError={()=>setImageFailed(true)}/>:<Theater size={36} aria-hidden="true"/>}</div>
        <div>{show.genere && <p className="sa-show-dialog-genre">{show.genere}</p>}<h2 id="show-details-title">{show.titolo}</h2></div>
      </header>
      {plot && <section><h3>Trama</h3><p>{plot}</p></section>}
      {(director || cast) && <dl>{director && <div><dt>Regia</dt><dd>{director}</dd></div>}{cast && <div><dt>In scena</dt><dd>{cast}</dd></div>}</dl>}
      {!plot && !director && !cast && <p className="sa-show-details-empty">I dettagli dello spettacolo saranno disponibili a breve.</p>}
    </div>
    <footer><button type="button" onClick={onDates}>Vedi date <ArrowRight size={20}/></button>{programme && <a className="sa-programme-link" href={programme} target="_blank" rel="noopener">Programma di sala <span aria-hidden="true">↗</span></a>}</footer>
  </dialog>;
}
