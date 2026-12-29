import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, MapPin, Maximize2, Minus, Plus, Ticket, X } from 'lucide-react';
import Seo from '../components/Seo';
import { watchRows } from '../lib/backend';
import { directions, publicUrl } from '../lib/brand.mjs';
import SeasonPortrait, { seasonArtwork } from '../components/SeasonPortrait';

export default function WelcomePageIntro({onEnter, entering}) {
  const [poster, setPoster] = useState(seasonArtwork);
  const [magnified, setMagnified] = useState(false);
  const preview = useRef(null);
  const posterTrigger = useRef(null);
  const previewScroll = useRef(null);

  useEffect(() => watchRows('sitePublic', rows => setPoster(rows[0]?.poster || seasonArtwork), () => {}, {id:'rassegna'}), []);

  useLayoutEffect(() => {
    const area = previewScroll.current;
    if (!area || !preview.current?.open) return;
    // The programme runs down the left side of the XI edition's poster.
    area.scrollLeft = 0;
    area.scrollTop = 0;
  }, [magnified]);

  function openPoster(event) {
    posterTrigger.current = event.currentTarget;
    preview.current?.showModal();
  }

  function panPoster(direction) {
    const area = previewScroll.current;
    area?.scrollBy({left:direction * Math.round(area.clientWidth * .74)});
  }

  return (
    <section className="ar-landing" aria-labelledby="welcome-title">
      <Seo title="L’essere e l’umano · Artenauta Teatro"
        description="XI edizione al Teatro Comunale Diana di Nocera Inferiore. Otto spettacoli dal 22 gennaio al 3 giugno 2027. Scopri il programma e prenota il tuo posto."
        url={publicUrl()} image={publicUrl(seasonArtwork)} />
      <header className="ar-intro-nav">
        <img src="/scena/logo-360w.webp" alt="Artenauta Teatro" width="144" height="93" />
        <a href={directions} target="_blank" rel="noopener noreferrer">
          <MapPin size={19} aria-hidden="true" />
          <span>Teatro Comunale Diana <small>Nocera Inferiore</small></span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </header>
      <div className="ar-season">
        <SeasonPortrait onOpen={openPoster} disabled={entering} />
        <div className="ar-intro-body">
          <p className="ar-kicker">Rassegna teatrale · XI edizione</p>
          <h1 id="welcome-title" aria-label="L’essere e l’umano">L’essere <em>&amp; l’umano</em></h1>
          <p className="ar-season-dates">
            <CalendarDays size={18} aria-hidden="true" />
            <span>22 gennaio – 3 giugno 2027</span>
            <span className="ar-show-count">8 spettacoli</span>
          </p>
          <div className="ar-intro-actions">
            <button className="ar-landing-entry" type="button" disabled={entering} onClick={onEnter}>
              <Ticket size={21} aria-hidden="true" />
              <span>{entering ? 'Si apre il sipario…' : 'Prenota il tuo posto'}</span>
              <ArrowRight size={20} aria-hidden="true" />
            </button>
            <button type="button" className="ar-poster-action" disabled={entering}
              aria-label="Ingrandisci la locandina della rassegna" aria-haspopup="dialog" aria-controls="ar-poster-preview"
              onClick={openPoster}>
              <Maximize2 size={16} aria-hidden="true" /> Vedi locandina
            </button>
          </div>
        </div>
      </div>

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
              <img src={poster} loading="lazy" decoding="async" draggable={false} alt="Programma della XI edizione di L’essere e l’umano"
                onError={() => setPoster(seasonArtwork)} />
            </div>
          </div>
        </div>
      </dialog>
    </section>
  );
}
