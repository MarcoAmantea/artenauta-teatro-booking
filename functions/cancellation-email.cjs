const {sendAdminEmail}=require('./brevo.cjs');
'use strict';
const {emailParams}=require('./email-payload.cjs');
function cancellationParams(job,to){
 const p=emailParams(job.booking,job.bookingId,'admin',to,job.show);
 const partial=job.remainingSeats?.length>0;
 return {...p,email_heading:partial?'Disdetta parziale':'Prenotazione disdetta',email_eyebrow:'Disdetta dello spettatore',
  email_intro:partial?'Posti liberati: '+job.booking.seats.join(', ')+'. Restano confermati: '+job.remainingSeats.join(', ')+'.':'Lo spettatore ha annullato la prenotazione. I posti indicati sono stati liberati sulla piantina.',
  oggetto_email:'DISDETTA · '+p.show_title_plain,
  show_title:'DISDETTA · '+p.show_title_plain,booking_status:'Annullata dallo spettatore · Posti liberati',
  payment_label:job.booking.pagato||['paid','manual_paid'].includes(job.booking.status)?'Importo già incassato · Nessun rimborso automatico':'Prenotazione annullata · Nessun incasso',
  email_cta_label:'Apri il pannello admin',calendar_url:'',email_note:'Disdetta confermata. Nessun rimborso automatico.'};
}
function makeCancellationMailer({db,send=sendAdminEmail,now=Date.now}){
 async function deliver(id){
  const ref=db.collection('cancellationEmailJobs').doc(id);
  const job=await db.runTransaction(async tx=>{
   const data=(await tx.get(ref)).data();
   if(!data||data.status==='sent'||data.nextAttemptAtMs>now())return null;
   tx.update(ref,{status:'sending',nextAttemptAtMs:now()+120000,attempts:(data.attempts||0)+1});return data;
  });
  if(!job)return;
  try{
   if(process.env.ENABLE_EMAILS!=='true')throw Error('Invio disabilitato');
   await send(cancellationParams(job,(await require("./site-settings.cjs").recipients(db)).companyEmail));
   await ref.update({status:'sent',sentAtMs:now(),nextAttemptAtMs:null,lastError:null});
  }catch(error){await ref.update({status:'pending',nextAttemptAtMs:now()+300000,lastError:String(error.message).slice(0,160)});}
 }
 async function sweep(){
  const pending=await db.collection('cancellationEmailJobs').where('nextAttemptAtMs','>',0).where('nextAttemptAtMs','<=',now()).orderBy('nextAttemptAtMs').limit(20).get();
  for(const doc of pending.docs){await deliver(doc.id);await new Promise(r=>setTimeout(r,1100));}
 }
 return {deliver,sweep};
}
module.exports={makeCancellationMailer,cancellationParams};
