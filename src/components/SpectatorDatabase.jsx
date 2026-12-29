import {useAdminAuth} from '../context/AdminAuthContext';
import {useEffect,useRef,useState} from 'react';
import {collection,getDocsFromServer} from 'firebase/firestore';
import {Database,Download} from 'lucide-react';
import {db} from '../lib/firebase';
import {spectatorDatabase} from '../lib/spectatorDocuments';
export default function SpectatorDatabase({company}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState(null);
 const {reauthenticate}=useAdminAuth();
 const active=useRef(false);
 useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
 async function download(event) {
  event.preventDefault();
  const field=event.currentTarget.elements.namedItem('password');
  if(busy)return;setBusy(true);setError('');
  try {
   const confirmation=reauthenticate(field.value);
   field.value='';
   await confirmation;
   if(!active.current)return;
  }catch{
   setBusy(false);setError('Verifica non riuscita. Controlla la password e la connessione.');return;
  }
  try {
   const [live,audit]=await Promise.all(['prenotazioni','bookingCancellations'].map(name=>getDocsFromServer(collection(db,name))));
   const unpack=snapshot=>snapshot.docs.map(d=>({...d.data(),id:d.id}));
   const people=spectatorDatabase(unpack(live),unpack(audit));
   const generated=new Date();
   const [{jsPDF},{default:autoTable}]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);
   const pdf=new jsPDF();pdf.setFontSize(18);pdf.text(company+' | Database spettatori',14,20);
   pdf.setFontSize(10);pdf.text('Aggiornato al '+generated.toLocaleString('it-IT')+' · '+people.length+' nominativi',14,29);
   pdf.text('Tutte le sale e tutte le date. Ordinamento per cognome.',14,36);
   autoTable(pdf,{startY:43,head:[['Cognome','Nome','Telefono','Email','N. pren.']],body:people.map(p=>[p.lastName||'-',p.firstName||'-',p.phone||'-',p.email||'-',p.bookings]),styles:{fontSize:9,cellPadding:3,overflow:'linebreak'},headStyles:{fillColor:[28,28,30]},columnStyles:{0:{cellWidth:35},1:{cellWidth:31},2:{cellWidth:33},3:{cellWidth:60},4:{cellWidth:23}},margin:{bottom:20},didDrawPage:()=>{pdf.setFontSize(8);pdf.text('Uso amministrativo riservato · Pagina '+pdf.internal.getNumberOfPages(),14,287);}});
   if(!people.length)pdf.text('Nessun nominativo disponibile.',14,65);
   if(!active.current)return;
   pdf.save('database-spettatori-'+generated.toISOString().slice(0,10)+'.pdf');
   setResult({count:people.length,time:generated.toLocaleString('it-IT')});
  }catch{setError('Download non riuscito. Verifica la connessione e i permessi amministratore, poi riprova.');}finally{setBusy(false);}
 }
 return <section className="sa-panel" aria-busy={busy}><Database size={30}/><h2>Contatti degli spettatori</h2><p>Tutti gli spettacoli, anche quelli passati.</p><form onSubmit={download}><label className="sa-field"><span>Conferma la password per esportare la rubrica</span><input type="password" autoComplete="current-password" name="password" required disabled={busy}/></label><button type="submit" className="sa-primary" style={{display:'inline-flex',alignItems:'center',gap:10,padding:'14px 20px',margin:'16px 0',maxWidth:'100%',whiteSpace:'normal'}} disabled={busy} ><Download size={20}/>{busy?'Preparazione del PDF…':'Scarica PDF'}</button></form><div role="status">{result&&<p>Ultimo download: {result.time} · {result.count} nominativi</p>}</div>{error&&<p role="alert">{error}</p>}<p><small>PDF riservato agli amministratori. Include le disdette archiviate ed esclude i dati eliminati e gli accompagnatori senza nome.</small></p></section>;
}
