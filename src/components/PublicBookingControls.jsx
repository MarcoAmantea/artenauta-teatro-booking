import { useEffect, useRef, useState } from 'react';
import { Lock, LockOpen, Search, X } from 'lucide-react';
import { saveShow } from '../lib/backend';
import { showTime } from '../lib/spectatorDocuments';
import './PublicBookingControls.css';

const schedule = new Intl.DateTimeFormat('it-IT', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Rome',
});
const dates = count => count === 1 ? '1 data' : count + ' date';
const keyFor = show => JSON.stringify([show.id, showTime(show), show.titolo]);

export default function PublicBookingControls({ shows, now, connected, reauthenticate }) {
  const [action, setAction] = useState(null);
  const [notice, setNotice] = useState('');
  const upcoming = shows.filter(show => showTime(show) > now);
  const paused = upcoming.filter(show => show.prenotazioniChiuse).length;

  function choose(action) {
    setNotice('');
    setAction(action);
  }

  return (
    <section className="at-card pb-controls" aria-labelledby="pb-heading">
      <div>
        <h2 id="pb-heading">Prenotazioni dal sito</h2>
        <p>{!connected ? 'In attesa di connessione' : !upcoming.length ? 'Nessuna data futura'
          : paused === 0 ? 'Nessuna sospensione' : <strong>{paused} su {upcoming.length} in pausa</strong>}
          {' · '}Il pannello admin resta operativo.
        </p>
      </div>
      <div className="pb-buttons">
        <button type="button" disabled={!connected || paused === upcoming.length} onClick={() => choose('pause')}><Lock size={16}/>Sospendi</button>
        <button type="button" disabled={!connected || !paused} onClick={() => choose('resume')}><LockOpen size={16}/>Riapri</button>
      </div>
      {notice && <p className="pb-notice" role="status">{notice}</p>}
      {action && <BookingDialog pause={action === 'pause'} connected={connected} reauthenticate={reauthenticate}
        shows={upcoming} onClose={message => { setNotice(message); setAction(null); }}/>}
    </section>
  );
}

function BookingDialog({ pause, shows, connected, reauthenticate, onClose }) {
  const dialog = useRef(null);
  const [selection, setSelection] = useState(new Set());
  const [search, setSearch] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const busy = Boolean(progress);
  const action = pause ? 'Sospendi' : 'Riapri';
  const eligible = shows.filter(show => Boolean(show.prenotazioniChiuse) !== pause);
  const query = search.trim().toLowerCase();
  const visible = eligible.filter(show => show.titolo.toLowerCase().includes(query));
  const targets = eligible.filter(show => selection.has(keyFor(show)));
  const allVisible = visible.length > 0 && visible.every(show => selection.has(keyFor(show)));

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  function toggle(rows, checked) {
    setSelection(previous => {
      const next = new Set(previous);
      for (const row of rows) {
        if (checked) next.add(keyFor(row));
        else next.delete(keyFor(row));
      }
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !connected || !targets.length) return;
    setError('');
    if (!pause) {
      const password = event.currentTarget.elements.password;
      setProgress('Verifica in corso…');
      try {
        await reauthenticate(password.value);
      } catch {
        setError('Verifica non riuscita. Controlla la password e riprova.');
        setProgress('');
        return;
      } finally {
        password.value = '';
      }
    }

    // Keep the confirmed list stable as each write updates the live calendar.
    const failed = new Set();
    let saved = 0;
    for (const [index, show] of targets.entries()) {
      setProgress('Aggiornamento ' + (index + 1) + ' di ' + targets.length);
      try {
        if (showTime(show) <= Date.now()) continue;
        await saveShow(show.id, {
          prenotazioniChiuse: pause,
          prenotazioniChiuseAt: pause ? new Date().toISOString() : null,
        });
        saved++;
      } catch {
        failed.add(keyFor(show));
      }
    }
    if (!failed.size) {
      const skipped = targets.length - saved;
      const result = saved ? 'Prenotazioni ' + (pause ? 'sospese' : 'riaperte') + ' per ' + dates(saved) + '.' : '';
      onClose(skipped ? result + ' Spettacoli già iniziati e ignorati: ' + skipped + '.' : result);
      return;
    }
    setSelection(failed);
    setSearch('');
    setError('Aggiornamento non riuscito per ' + dates(failed.size) + '. Riprova con le date rimaste selezionate.');
    setProgress('');
  }

  return (
    <dialog className="pb-dialog" ref={dialog} aria-labelledby="pb-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(''); }}>
      <form onSubmit={submit}>
        <header>
          <div className="pb-heading">
            <h2 id="pb-title">{action} prenotazioni</h2>
            <button type="button" disabled={busy} aria-label="Chiudi" onClick={() => onClose('')}><X size={20}/></button>
          </div>
          <p>{pause ? 'Solo per il pubblico. Puoi ancora inserire spettatori e abbonati.' : 'Scegli le date da riaprire al pubblico. I limiti dei posti restano invariati.'}</p>
          <label className="pb-search"><Search size={17}/><input type="search" aria-label="Cerca spettacolo" placeholder="Cerca spettacolo" value={search} disabled={busy} onChange={event => setSearch(event.target.value)}/></label>
          <div className="pb-all">
            <label><input type="checkbox" checked={allVisible} disabled={busy || !visible.length} onChange={event => toggle(visible, event.target.checked)}/>
            {query ? 'Tutte le date trovate' : 'Tutte le date'} ({visible.length})</label>
            {targets.length > 0 && <button type="button" disabled={busy} onClick={() => setSelection(new Set())}>Azzera</button>}
          </div>
        </header>
        <div className="pb-list">
          {visible.map(show => (
            <label key={show.id}>
              <input type="checkbox" checked={selection.has(keyFor(show))} disabled={busy} onChange={event => toggle([show], event.target.checked)}/>
              <span>{show.titolo}<small>{schedule.format(showTime(show))}{show.attivo === false && ' · Non pubblicato'}</small></span>
            </label>
          ))}
          {!visible.length && !busy && <p>{query ? 'Nessun risultato' : 'Nessuna data disponibile'}</p>}
        </div>
        <footer>
          {!pause && <input type="password" autoComplete="current-password" name="password" required aria-label="Password amministratore" placeholder="Password amministratore" disabled={busy}/>}
          {targets.length > 0 && query && targets.some(show => !visible.includes(show)) && <p>La selezione include anche date fuori dalla ricerca.</p>}
          {error && <p role="alert">{error}</p>}
          {!connected && <p role="alert">Connessione interrotta. Attendi il ripristino.</p>}
          <button type="submit" disabled={!connected || busy || !targets.length} aria-live="polite">
            {progress || (targets.length ? action + ' per ' + dates(targets.length) : 'Seleziona le date')}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
