'use strict';
const {cancellationNoticeHours}=require('./booking-policy.json');
const {FieldValue}=require('firebase-admin/firestore');
const {formatEmailDate,describeSeats}=require('./email-format.cjs');
function normalizeSmsPhone(value){
 let n=String(value||'').trim().replace(/[\s().-]/g,'');
 if(n.startsWith('00'))n='+'+n.slice(2);
 if(/^3\d{8,9}$/.test(n))n='+39'+n;
 if(!/^\+[1-9]\d{7,14}$/.test(n))throw new Error('Inserisci un numero di cellulare valido, con prefisso internazionale se non italiano.');
 return n;
}
function smsBody(b){
 const title=String(b.showTitle||'Spettacolo').replace(/\s+/g,' ').slice(0,100);
 const cash=b.paymentMethod==='cash';
 const amount=new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format((b.amountTotal||0)/100);
 return `Artenauta Teatro - Prenotazione confermata\n${title}\n${formatEmailDate(b.showDateTime)}\n${describeSeats(b.seats).replace(/\n/g,'; ')}\n${cash?'Da pagare in cassa':'Pagato online'}: ${amount}. ${cash?'Disdici fino a '+cancellationNoticeHours+' ore prima dello spettacolo. ':''}Dettagli nella tua email.`;
}
function queueSms(ctx,ref){
 if(process.env.ENABLE_SMS==='true')ctx.set(ref,{status:'pending',createdAt:FieldValue.serverTimestamp()});
}
function makeSms({db,env=process.env,send=fetch,now=Date.now}){
 return async function deliver(bookingId){
  if(env.ENABLE_SMS!=='true')return;
  const account=env.TWILIO_ACCOUNT_SID,token=env.TWILIO_AUTH_TOKEN,service=env.TWILIO_MESSAGING_SERVICE_SID;
  if(!/^AC[0-9a-f]{32}$/i.test(account||'')||!token||!/^MG[0-9a-f]{32}$/i.test(service||''))throw new Error('Configurazione SMS incompleta');
  const jobRef=db.collection('smsJobs').doc(bookingId),bookingRef=db.collection('prenotazioni').doc(bookingId);
  const booking=await db.runTransaction(async tx=>{
   const [j,s]=await Promise.all([tx.get(jobRef),tx.get(bookingRef)]);const job=j.data(),b=s.data();
   if(!job)return null;
   // A crashed or timed-out request may already have reached Twilio. Never send it twice.
   if(job.status==='dispatching'){
    if(now()-job.startedAtMs>300000)tx.update(jobRef,{status:'unknown',errorCode:'dispatch_interrupted'});
    return null;
   }
   if(job.status!=='pending')return null;
   if(!b||!['paid','manual_unpaid','manual_paid'].includes(b.status)||now()-job.createdAt.toMillis()>86400000){
    tx.update(jobRef,{status:'cancelled'});return null;
   }
   try{b.smsPhone=normalizeSmsPhone(b.phone);}catch{
    tx.update(jobRef,{status:'invalid_phone'});return null;
   }
   tx.update(jobRef,{status:'dispatching',startedAtMs:now()});return b;
  });
  if(!booking)return;
  let response;
  try{
   response=await send(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,{
    method:'POST',headers:{Authorization:'Basic '+Buffer.from(account+':'+token).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({To:booking.smsPhone,MessagingServiceSid:service,Body:smsBody(booking)}).toString(),signal:AbortSignal.timeout(12000),
   });
  }catch{
   await jobRef.update({status:'unknown',errorCode:'network_uncertain'});return;
  }
  if(response.status===429){await jobRef.update({status:'pending',errorCode:'rate_limited'});throw new Error('SMS rate limited');}
  if(!response.ok){
   await jobRef.update({status:response.status>=500?'unknown':'rejected',errorCode:'http_'+response.status});return;
  }
  let data;try{data=await response.json();}catch{await jobRef.update({status:'unknown',errorCode:'invalid_response'});return;}
  if(!/^SM[0-9a-f]{32}$/i.test(data.sid||'')){await jobRef.update({status:'unknown',errorCode:'missing_message_id'});return;}
  // Accepted by Twilio is not proof of delivery to the handset; retain its SID for tracking.
  await jobRef.update({status:'accepted',providerStatus:data.status||'accepted',messageSid:data.sid,acceptedAt:FieldValue.serverTimestamp(),errorCode:null});
 };
}
module.exports={normalizeSmsPhone,smsBody,queueSms,makeSms};
