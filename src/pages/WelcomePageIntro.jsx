import { useEffect, useState } from 'react';
import { Ticket } from 'lucide-react';
import Seo from '../components/Seo';
import { watchRows } from '../lib/backend';
import { publicUrl } from '../lib/brand.mjs';

export default function WelcomePageIntro({onEnter, entering}) {
  const [poster, setPoster] = useState('');
  useEffect(() => watchRows('sitePublic', rows => setPoster(rows[0]?.poster || ''), () => {}, {id:'rassegna'}), []);
  const year = new Intl.DateTimeFormat('it-IT', {year:'numeric', timeZone:'Europe/Rome'}).format(new Date());
  return (
    <section className="ar-landing" aria-labelledby="welcome-title" onPointerMove={event=>{
      if(event.pointerType!=='mouse'||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      const bounds=event.currentTarget.getBoundingClientRect();
      event.currentTarget.style.setProperty('--beam-x',Math.round((event.clientX-bounds.left)/bounds.width*100)+'%');
    }}>
      <Seo title="Artenauta Teatro · Prenota al Teatro Diana" description="Scopri la rassegna di Artenauta Teatro e scegli il tuo posto al Teatro Comunale Diana." url={publicUrl()} />
      <div className="ar-proscenium" aria-hidden="true"><i/><i/></div>
      <img className="ar-landing-logo" src="/logo-compagnia.png" alt="Artenauta Teatro" width="172" height="111" />
      <h1 id="welcome-title">La rassegna <em>teatrale</em></h1>
      <figure className="ar-landing-poster">
        {poster ? <img src={poster} alt="Locandina della rassegna teatrale di Artenauta" fetchPriority="high" onError={()=>setPoster('')} /> : (
          <div className="ar-landing-placeholder">
            <span>Teatro Comunale Diana</span>
            <img src="/logo-compagnia.png" alt="" width="210" height="135" />
            <strong>{year}</strong>
          </div>
        )}
      </figure>
      <button className="ar-cta ar-landing-entry" type="button" disabled={entering} onClick={onEnter}>
        <Ticket size={21} aria-hidden="true" /> Entra nella biglietteria
      </button>
    </section>
  );
}
