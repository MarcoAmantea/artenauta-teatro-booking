import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Maximize2, Minus, Plus, Ticket, X } from 'lucide-react';
import Seo from '../components/Seo';
import { watchRows } from '../lib/backend';
import { publicUrl } from '../lib/brand.mjs';

export default function WelcomePageIntro({onEnter, entering}) {
  const [poster, setPoster] = useState('');
  const [magnified, setMagnified] = useState(false);
  const preview = useRef(null);
  const posterTrigger = useRef(null);
  const previewScroll = useRef(null);

  useEffect(() => watchRows('sitePublic', rows => setPoster(rows[0]?.poster || ''), () => {}, {id:'rassegna'}), []);

  useLayoutEffect(() => {
    const area = previewScroll.current;
    if (!area || !preview.current?.open) return;
    area.scrollLeft = magnified ? (area.scrollWidth - area.clientWidth) / 2 : 0;
    area.scrollTop = 0;
  }, [magnified]);

  function panPoster(direction) {
    const area = previewScroll.current;
    area?.scrollBy({left:direction * Math.round(area.clientWidth * .74)});
  }

  const year = new Intl.DateTimeFormat('it-IT', {year:'numeric', timeZone:'Europe/Rome'}).format(new Date());

  function moveLight(event) {
    if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = Math.round((event.clientX - bounds.left) / bounds.width * 100);
    event.currentTarget.style.setProperty('--beam-x', position + '%');
  }

  return (
    <section className="ar-landing" aria-labelledby="welcome-title" onPointerMove={moveLight}>
      <Seo title="Artenauta Teatro · Prenota al Teatro Diana" description="Scopri la rassegna di Artenauta Teatro e scegli il tuo posto al Teatro Comunale Diana." url={publicUrl()} />
      <div className="ar-proscenium" aria-hidden="true"><i/><i/></div>
      <img className="ar-landing-logo" src="/logo-compagnia.png" alt="Artenauta Teatro" width="172" height="111" />
      <h1 id="welcome-title">La rassegna <em>teatrale</em></h1>

      <figure className="ar-landing-poster">
        {poster ? (
          <div key={poster} className="ar-poster-open">
            <button type="button" className="ar-poster-entry" disabled={entering}
              aria-label="Entra nella biglietteria dalla locandina" onClick={onEnter}>
              <img src={poster} alt="Locandina della rassegna teatrale di Artenauta" fetchPriority="high"
                onError={() => setPoster('')} />
            </button>
            <button type="button" className="ar-poster-action" ref={posterTrigger} disabled={entering}
              aria-label="Ingrandisci la locandina della rassegna" aria-haspopup="dialog" aria-controls="ar-poster-preview"
              onClick={() => preview.current?.showModal()}>
              <Maximize2 size={16} aria-hidden="true"/> <span>Ingrandisci</span>
            </button>
          </div>
        ) : (
          <button type="button" className="ar-landing-placeholder" disabled={entering}
            aria-label="Entra nella biglietteria dalla locandina" onClick={onEnter}>
            <span>Teatro Comunale Diana</span>
            <strong>{year}</strong>
          </button>
        )}
      </figure>

      <button className="ar-cta ar-landing-entry" type="button" disabled={entering} onClick={onEnter}>
        <span className="ar-entry-stub"><Ticket size={22} aria-hidden="true"/></span>
        <span className="ar-entry-text">{entering ? 'Si apre il sipario…' : 'Prenota il tuo posto a teatro'}</span>
        <ArrowRight className="ar-entry-arrow" size={20} aria-hidden="true"/>
      </button>

      {poster && (
        <dialog id="ar-poster-preview" className="ar-poster-preview" aria-label="Locandina della rassegna"
          ref={preview}
          onClick={event => {
            if (event.target === event.currentTarget) preview.current?.close();
          }}
          onClose={() => {
            setMagnified(false);
            posterTrigger.current?.focus({preventScroll:true});
          }}>
          <div className="ar-poster-preview-layout">
            <div className="ar-poster-toolbar">
              {magnified && <div className="ar-poster-pan" role="group" aria-label="Sposta la locandina">
                <button type="button" className="ar-poster-preview-button" aria-label="Sposta verso sinistra" onClick={()=>panPoster(-1)}><ArrowLeft size={20} aria-hidden="true"/></button>
                <button type="button" className="ar-poster-preview-button" aria-label="Sposta verso destra" onClick={()=>panPoster(1)}><ArrowRight size={20} aria-hidden="true"/></button>
              </div>}
              <button type="button" className="ar-poster-preview-button" aria-pressed={magnified} aria-label="Zoom locandina"
                onClick={() => setMagnified(value => !value)}>
                {magnified ? <Minus size={18} aria-hidden="true"/> : <Plus size={18} aria-hidden="true"/>}
                <span>{magnified ? "Adatta" : "Zoom"}</span>
              </button>
              <button type="button" className="ar-poster-preview-button" autoFocus aria-label="Chiudi locandina"
                onClick={() => preview.current?.close()}><X size={23} aria-hidden="true"/></button>
            </div>
            <div className="ar-poster-preview-scroll" ref={previewScroll} data-zoomed={magnified} role="region"
              aria-label="Anteprima della locandina" tabIndex={magnified ? 0 : undefined}>
              <div className="ar-poster-preview-image">
                <img src={poster} loading="lazy" decoding="async" draggable={false} alt="Locandina della rassegna teatrale di Artenauta" />
              </div>
            </div>
          </div>
        </dialog>
      )}
    </section>
  );
}
