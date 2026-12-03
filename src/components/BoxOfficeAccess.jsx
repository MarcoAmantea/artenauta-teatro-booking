import { useState } from 'react';
import { ExternalLink, KeyRound } from 'lucide-react';
import { invoke } from '../lib/backend';

export default function BoxOfficeAccess() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');

  async function save(event) {
    event.preventDefault();
    const allowed = event.nativeEvent.submitter?.value !== 'revoke';
    setBusy(true);
    setProblem('');
    setMessage('');
    try {
      await invoke('adminSetBoxOfficeAccess', { email: email.trim(), allowed });
      setMessage(allowed ? 'Accesso al botteghino abilitato.' : 'Accesso al botteghino revocato.');
    } catch (error) {
      setProblem(error.message || 'Aggiornamento non riuscito.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="sa-panel" aria-labelledby="box-office-access">
    <form className="ar-settings-form" onSubmit={save}>
      <h2 id="box-office-access"><KeyRound size={20} aria-hidden="true" /> Accessi al Botteghino Diana</h2>
      <p>Usa l’indirizzo di un account già creato in Firebase Authentication. Il personale potrà consultare i posti e registrare pagamenti e ritiri.</p>
      <a href="/botteghino/" target="_blank" rel="noopener noreferrer">Apri l’app del botteghino <ExternalLink size={16} aria-hidden="true" /></a>
      <label>Email dell’operatore<input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>
      <div className="ar-settings-actions">
        <button type="submit" className="sa-primary" value="allow" disabled={busy}>Abilita accesso</button>{' '}
        <button type="submit" className="sa-remove-poster" value="revoke" disabled={busy}>Revoca accesso</button>
      </div>
      {message && <p role="status">{message}</p>}
      {problem && <p role="alert">{problem}</p>}
    </form>
  </section>;
}
