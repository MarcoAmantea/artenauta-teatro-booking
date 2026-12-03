'use strict';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function page(title,body){return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(title)} · Artenauta Teatro</title><style>body{margin:0;background:#080808;color:#fff;font:18px/1.6 system-ui,sans-serif}main{box-sizing:border-box;width:min(100%,620px);margin:8vh auto;padding:24px}small{color:#ffcc00}h1{font-size:clamp(28px,6vw,38px);line-height:1.2}p{color:#ccc;overflow-wrap:anywhere}button{width:100%;min-height:56px;padding:16px;background:#ffcc00;color:#080808;border:0;border-radius:10px;font:700 18px system-ui;cursor:pointer}button:focus-visible{outline:3px solid white;outline-offset:4px}.box{padding:20px;border:1px solid #333;border-radius:12px}</style></head><body><main><small>ARTENAUTA TEATRO</small><h1>${escape(title)}</h1>${body}</main></body></html>`;}
function handler(attendance){return async(req,res)=>{
  res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').set('X-Content-Type-Options','nosniff').set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  if(!['GET','POST'].includes(req.method)){res.set('Allow','GET, POST').status(405).send('Metodo non consentito');return;}
  try{
    const input=req.method==='POST'?req.body:req.query;
    const result=await attendance.resolve(input?.id,input?.token,req.method==='POST');
    if(result.status==='pending'){
      const expiring=Number.isFinite(result.deadline);
      const close=expiring ? '<p>Conferma entro il ' + escape(new Date(result.deadline).toLocaleString('it-IT',{timeZone:'Europe/Rome'})) + '.</p>' : '';
      const note=expiring ? 'Senza conferma i posti saranno liberati. Pagherai in cassa.' : 'I posti restano riservati. Pagherai in cassa.';
      res.status(200).send(page('Ci sarai a teatro?',`<div class="box"><strong>${escape(result.title)}</strong><p>Posti ${escape(result.seats.join(', '))}</p>${close}</div><p>${note}</p><form method="post"><input type="hidden" name="id" value="${escape(input.id)}"><input type="hidden" name="token" value="${escape(input.token)}"><button type="submit">Confermo la presenza</button></form>`));return;
    }
    const messages={not_required:['Non serve confermare la presenza','Non è richiesta una conferma. La mancata risposta non annulla la prenotazione. Per disdire, usa il link personale di gestione della prenotazione.'],confirmed:['Presenza confermata','I tuoi posti rimangono riservati. Ti aspettiamo a teatro!'],expired:['Tempo per confermare scaduto','La richiesta non è più valida e i posti vengono liberati automaticamente. Contatta il teatro per verificare la disponibilità.'],cancelled:['Prenotazione annullata','Contatta il teatro per una nuova prenotazione.'],superseded:['Prenotazione aggiornata','Questa richiesta non è più necessaria. Contatta il teatro per informazioni.'],revoked:['Richiesta disattivata','Il teatro ha disattivato questa richiesta. Non è richiesta alcuna risposta.'],sending:['Invio in corso','Riapri questo link tra qualche istante.'],finished:['Spettacolo già iniziato','Contatta il teatro per informazioni.'],failed:['Richiesta non attiva','Contatta il teatro per ricevere un nuovo link.']};
    const [title,message]=messages[result.status]||['Richiesta non disponibile','Contatta il teatro.'];
    res.status(200).send(page(title,`<p role="status">${escape(message)}</p>`));
  }catch(error){res.status(400).send(page('Link non disponibile','<p>Controlla di aver aperto il link completo nell’email oppure contatta il teatro.</p>'));}
};}
module.exports={handler,page};
