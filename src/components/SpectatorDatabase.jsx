import {useState} from 'react';
import {collection,getDocsFromServer} from 'firebase/firestore';
import {Database,Download} from 'lucide-react';
import {db} from '../lib/firebase';
import {spectatorDatabase} from '../lib/spectatorDocuments';
export default function SpectatorDatabase({company}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState(null);
 async function download() {
  if(busy)return;setBusy(true);setError('');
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
   pdf.save('database-spettatori-'+generated.toISOString().slice(0,10)+'.pdf');
   setResult({count:people.length,time:generated.toLocaleString('it-IT')});
  }catch(e){console.error('Database export failed',e);setError('Download non riuscito. Verifica la connessione e i permessi amministratore, poi riprova.');}finally{setBusy(false);}
 }
 return <section className="sa-panel" aria-busy={busy}><Database size={30}/><h2>Il pubblico di {company}</h2><p>Un unico elenco alfabetico dei titolari delle prenotazioni, per tutte le sale e tutti gli spettacoli, anche passati.</p><p>Il PDF viene aggiornato quando lo scarichi. Nessun caricamento automatico in background.</p><button type="button" className="sa-primary" style={{display:'inline-flex',alignItems:'center',gap:10,padding:'14px 20px',margin:'16px 0',maxWidth:'100%',whiteSpace:'normal'}} disabled={busy} onClick={download}><Download size={20}/>{busy?'Preparazione del PDF…':'Scarica il database in PDF'}</button><div role="status">{result&&<p>Ultimo download: {result.time} · {result.count} nominativi</p>}</div>{error&&<p role="alert">{error}</p>}<p><small>Include i dati ancora conservati e le disdette archiviate. Gli accompagnatori senza nominativo e i dati eliminati definitivamente non sono recuperabili. Documento riservato agli amministratori.</small></p></section>;
}
