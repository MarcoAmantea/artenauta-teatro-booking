import { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { invoke } from '../lib/backend';
import { posterFileAccept, posterFileHint, preparePoster } from '../lib/poster.mjs';

export default function SiteSettingsPanel() {
  const [values,setValues]=useState(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [message,setMessage]=useState('');
  const file=useRef(null);
  useEffect(()=>{
    let active=true;
    invoke('adminGetSiteSettings').then(data=>{if(active)setValues(data);})
      .catch(error=>{if(active)setMessage(error.message);})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[]);
  const update=(key,value)=>setValues(current=>({...current,[key]:value}));
  async function save(event) {
    event.preventDefault();
    if(busy || uploading)return;
    setBusy(true);
    setMessage('');
    try {
      await invoke('adminSaveSiteSettings',values);
      setMessage('Impostazioni salvate.');
    } catch(error) {
      setMessage(error.message || 'Salvataggio non riuscito.');
    } finally {setBusy(false);}
  }
  async function upload(event) {
    const poster=event.target.files?.[0];
    if(!poster)return;
    setUploading(true);
    setMessage('');
    try {update('poster',await preparePoster(poster));}
    catch(error){setMessage(error.message);}
    finally {setUploading(false);if(file.current)file.current.value='';}
  }
  if(loading) return <p role="status">Caricamento impostazioni…</p>;
  if(!values) return <p role="alert">{message || 'Impostazioni non disponibili.'}</p>;
  return <section className="sa-panel" aria-label="Impostazioni del sito">
    <form className="ar-settings-form" onSubmit={save}>
      <h2>Locandina della rassegna</h2>
      <label className="sa-poster-picker"><ImagePlus size={22}/> {uploading?'Preparazione locandina…':'Scegli la locandina dal dispositivo'}
        <small>{posterFileHint}</small>
        <input ref={file} type="file" accept={posterFileAccept} disabled={busy||uploading} onChange={upload}/>
      </label>
      {values.poster ? <><img src={values.poster} alt="Anteprima della locandina"/><div><button type="button" className="sa-remove-poster" disabled={busy||uploading} onClick={()=>update('poster','')}>Rimuovi locandina</button></div></> : <p>La pagina di benvenuto usa la locandina provvisoria.</p>}
      <h2>Email di notifica</h2>
      <label>Compagnia<input required type="email" name="companyEmail" value={values.companyEmail} onChange={e=>update('companyEmail',e.target.value)}/></label>
      <label>Botteghino Teatro Diana<input required type="email" name="boxOfficeEmail" value={values.boxOfficeEmail} onChange={e=>update('boxOfficeEmail',e.target.value)}/></label>
      <div className="ar-settings-actions"><button type="submit" className="sa-primary" disabled={busy||uploading}>{busy?'Attendi…':'Salva impostazioni'}</button></div>
      <p role="status">{message}</p>
    </form>
  </section>;
}
