import { useEffect, useId, useRef, useState } from 'react';
import { Music2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';

const assets = import.meta.glob('../assets/musica/*.[mM][pP]3', { eager:true, query:'?url', import:'default' });
const tracks = Object.entries(assets)
  .sort(([a],[b]) => a.localeCompare(b, 'it', {numeric:true}))
  .map(([path,url]) => ({
    url,
    title:path.split('/').pop().replace(/\.mp3$/i,'').replace(/^\d+[ ._-]+/,'').replaceAll('_',' '),
  }));

const lastOpeningKey = 'artenauta-last-opening-track';

export function useSoundtrack() {
  const audio = useRef(null);
  const index = useRef(0);
  const lastOpening = useRef(-1);
  const pausedByVisitor = useRef(false);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [notice, setNotice] = useState('');

  function play() {
    const player = audio.current;
    if (!player || !tracks.length) return;
    if (!player.src) player.src=tracks[index.current].url;
    player.volume=.22;
    setNotice('');
    player.play().catch(error => {
      if (error.name !== 'AbortError') setNotice('Premi Riproduci per ascoltare la musica.');
    });
  }

  function select(next, resume = playing) {
    const player = audio.current;
    if (!player || !tracks.length) return;
    const target = (next + tracks.length) % tracks.length;
    index.current = target;
    setActive(target);
    player.src = tracks[target].url;
    setNotice('');
    if (resume) {
      pausedByVisitor.current = false;
      play();
    }
  }

  function start() {
    if (pausedByVisitor.current || !tracks.length) return;
    if (tracks.length === 1) {
      play();
      return;
    }

    let previous = lastOpening.current;
    try {
      const stored = localStorage.getItem(lastOpeningKey);
      const match = tracks.findIndex(track => track.url === stored);
      if (match >= 0) previous = match;
    } catch { /* Playback is available when browser storage is disabled. */ }

    const hasPrevious = previous >= 0;
    const draw = Math.floor(Math.random() * (tracks.length - Number(hasPrevious)));
    const next = hasPrevious && draw >= previous ? draw + 1 : draw;
    lastOpening.current = next;
    select(next, true);

    try { localStorage.setItem(lastOpeningKey, tracks[next].url); } catch { /* Keep the in-memory history. */ }
  }

  function toggle() {
    if (!audio.current) return;
    if (!audio.current.paused) {
      pausedByVisitor.current = true;
      audio.current.pause();
    } else {
      pausedByVisitor.current = false;
      if (audio.current.src) play();
      else start();
    }
  }

  return {
    tracks, active, playing, notice, select, toggle,
    start,
    pause: () => audio.current?.pause(),
    element: tracks.length ? <audio ref={audio} preload="none" onPlaying={()=>setPlaying(true)}
      onPause={()=>setPlaying(false)} onError={()=>{setPlaying(false);setNotice('Brano non disponibile. Prova il successivo.');}}
      onEnded={()=>select(index.current+1,true)} /> : null,
  };
}

export default function MusicControl({ soundtrack }) {
  const [open, setOpen] = useState(false);
  const controlsId = useId();
  const root = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    const closeOnEscape = event => { if (event.key==='Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  },[open]);
  const {tracks,active,playing,toggle,select,notice} = soundtrack;
  if (!tracks.length) return null;
  return <div className="ar-music" ref={root}>
    <button className="ar-music-trigger" type="button" ref={trigger} aria-label="Musica di scena"
      aria-expanded={open} aria-controls={open ? controlsId : undefined} onClick={()=>setOpen(!open)}>
      <Music2 size={19} aria-hidden="true" />
      {playing && <span className="ar-music-active" aria-hidden="true" />}
    </button>
    {open && <div id={controlsId} className="ar-music-popover" role="group" aria-label="Controlli musica">
      <header><strong>Musica di scena</strong><button type="button" aria-label="Chiudi miniplayer" onClick={()=>{setOpen(false);trigger.current?.focus();}}><X size={18}/></button></header>
      <label>Brano<select value={active} onChange={event=>select(Number(event.target.value),true)}>
        {tracks.map(({title,url},index)=><option value={index} key={url}>{title}</option>)}
      </select></label>
      <div className="ar-music-actions">
        <button type="button" aria-label="Brano precedente" disabled={tracks.length<2} onClick={()=>select(active-1,true)}><SkipBack size={18}/></button>
        <button type="button" className="ar-music-play" aria-label={playing?'Pausa':'Riproduci'} onClick={toggle}>{playing?<Pause size={18}/>:<Play size={18}/>}</button>
        <button type="button" aria-label="Brano successivo" disabled={tracks.length<2} onClick={()=>select(active+1,true)}><SkipForward size={18}/></button>
      </div>
      {notice && <small role="status">{notice}</small>}
    </div>}
  </div>;
}
