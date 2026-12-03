'use strict';
const {formatEmailDate,describeSeats}=require('./email-format.cjs');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function page(title,body){return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Artenauta Teatro</title><style>*{box-sizing:border-box}body{margin:0;background:#0b0b0b;color:#fff;font:17px/1.6 system-ui,sans-serif}main{max-width:640px;margin:0 auto;padding:40px 20px}header{color:#ffb9ad;font-weight:800;letter-spacing:2px}h1{font-size:clamp(28px,6vw,38px);line-height:1.2;margin:28px 0 18px}h2{font-size:24px;line-height:1.3}p{color:#ccc}h2,p,dd{overflow-wrap:anywhere}.card{padding:20px;background:#161616;border:1px solid #333;border-radius:12px;margin:20px 0}dl{margin:0}dt{font-size:13px;color:#aaa;margin-top:16px}dd{margin:4px 0;white-space:pre-line;font-weight:600}.state{color:#ffb9ad;font-weight:750}button,.button{display:block;width:100%;padding:16px;min-height:52px;background:#ffb9ad;color:#080808;border:0;border-radius:8px;font:750 17px system-ui;text-align:center;text-decoration:none;cursor:pointer}a{color:#ffb9ad}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid white;outline-offset:4px}label{display:flex;gap:12px;align-items:flex-start;padding:16px 0;margin-bottom:12px}input[type=checkbox]{width:24px;height:24px;flex-shrink:0;accent-color:#ffb9ad}.secondary{margin-top:16px;text-align:center}.note{padding:14px;border-left:3px solid #ffb9ad;background:#2b1620}small{display:block;color:#aaa;line-height:1.5;margin-top:28px}@media(max-width:360px){main{padding:24px 16px}.card{padding:16px}}</style></head><body><main><header>ARTENAUTA TEATRO</header><h1>${esc(title)}</h1>${body}<small>Questo link è personale: non condividerlo. Per assistenza, contatta il teatro tramite il <a href="https://www.artenautateatro.it/" rel="noreferrer">sito ufficiale</a>.</small></main></body></html>`;}
function details(r){return `<section class="card" aria-label="Riepilogo prenotazione"><p class="state">Prenotazione confermata</p><h2>${esc(r.title)}</h2><dl><dt>Intestatario</dt><dd>${esc(r.name)}</dd><dt>Data e ora</dt><dd>${esc(formatEmailDate(r.date))}</dd><dt>I tuoi posti</dt><dd>${esc(describeSeats(r.seats))}</dd><dt>${r.isPaid?'Importo pagato':'Importo prenotazione'}</dt><dd>${esc(new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(r.amountTotal/100))} · ${esc(r.payment)}</dd></dl></section>`;}
function handler(service){return async(req,res)=>{
 res.set('Cache-Control','no-store, private').set('Referrer-Policy','no-referrer').set('X-Content-Type-Options','nosniff').set('X-Robots-Tag','noindex, nofollow').set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 if(!['GET','POST'].includes(req.method))return res.set('Allow','GET, POST').status(405).send('Metodo non consentito');
 try{
  const input=req.method==='POST'?req.body:req.query;
  if(!input||typeof input.id!=='string'||typeof input.token!=='string')throw new Error('Link non valido');
  // Email scanners and previews only read; cancellation requires a separate confirmed POST.
  const cancelling=req.method==='POST'&&input.action==='cancel'&&input.confirm==='yes';
  const chosen=typeof input.seat==='string'?[input.seat]:input.seat;
  const selection=input.scope==='all'?undefined:(Array.isArray(chosen)?chosen:[]);
  const r=cancelling?await service.cancel(input.id,input.token,input.revision,selection):await service.read(input.id,input.token);
  if(r.status==='cancelled')return res.status(200).send(page('Prenotazione annullata','<p role="status">La prenotazione è stata annullata. I posti non sono più riservati a tuo nome. Non viene emesso alcun rimborso automatico.</p><a class="button" href="https://www.artenautateatro.it/">Torna agli spettacoli</a>'));
  if(r.status!=='active')return res.status(200).send(page('Prenotazione non disponibile','<p>La prenotazione potrebbe essere stata annullata o modificata dal teatro. Contattaci per verificare.</p>'));
  const hidden=`<input type="hidden" name="id" value="${esc(input.id)}"><input type="hidden" name="token" value="${esc(input.token)}">`;
  const url=`?id=${encodeURIComponent(input.id)}&token=${encodeURIComponent(input.token)}`;
  let body=details(r);
  if(r.freed)body+='<p class="note" role="status">Disdetta confermata per i posti '+esc(r.freed.join(', '))+'. Gli altri posti restano prenotati.</p>';
  if(r.invalidSelection)body+='<p class="note" role="alert">Scegli almeno un posto della tua prenotazione.</p>';
  if(r.changed)body+='<p class="note" role="alert">La prenotazione è cambiata. Controlla i dati aggiornati prima di annullare.</p>';
  const review=req.method==='POST'&&(input.action==='review'||r.invalidSelection)&&r.canCancel;
  if(review){
   const fields=hidden+'<input type="hidden" name="action" value="cancel"><input type="hidden" name="revision" value="'+esc(r.revision)+'">';
   if(r.isPaid)body+='<p class="note">La disdetta libera i posti. Il pagamento resta registrato e non viene emesso un rimborso automatico.</p>';
   if(r.seats.length>1){
    body+=`<form class="card" method="post" action="${esc(url)}">${fields}<input type="hidden" name="scope" value="selected"><fieldset><legend>Scegli i posti da liberare</legend>${r.seats.map(seat=>`<label><input type="checkbox" name="seat" value="${esc(seat)}">${esc(describeSeats([seat],r))}</label>`).join('')}</fieldset><label><input type="checkbox" name="confirm" value="yes" required>Confermo la disdetta dei soli posti selezionati.</label><button>Conferma annullamento dei posti selezionati</button></form>`;
   }
   body+=`<form class="card" method="post" action="${esc(url)}">${fields}<input type="hidden" name="scope" value="all"><label><input type="checkbox" name="confirm" value="yes" required>Confermo di voler liberare tutti i posti (${esc(r.seats.join(', '))}).</label><button>Conferma annullamento completo</button></form><p class="secondary"><a href="${esc(url)}">Mantieni la prenotazione</a></p>`;
  }else{
   body+=`<p>${esc(r.reason)}</p>`;
   if(r.canCancel)body+=`<p>Termine per annullare: <strong>${esc(formatEmailDate(r.deadline))}</strong>.</p><form method="post" action="${esc(url)}">${hidden}<input type="hidden" name="action" value="review"><button type="submit">Annulla la prenotazione</button></form>`;
  }
  if(r.contactUrl)body+='<p class="secondary"><a href="'+esc(r.contactUrl)+'" rel="noreferrer">Comunica con la compagnia</a></p>';
  return res.status(200).send(page(review?'Vuoi annullare la prenotazione?':'La tua prenotazione',body));
 }catch{return res.status(400).send(page('Link non disponibile','<p>Apri il link completo dall’email di conferma oppure contatta il teatro per assistenza.</p>'));}
};}
module.exports={handler,page};
