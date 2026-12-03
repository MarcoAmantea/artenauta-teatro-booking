'use strict';
const crypto=require('node:crypto');
const {FieldValue}=require('firebase-admin/firestore');
const M=require('./model.cjs');
const {priceSubset}=require('./ticket-pricing.cjs');
const {contactUrl}=require('./booking-contact.cjs');
const {cancellationNoticeHours}=require('./booking-policy.json');
const cancellationWindowMs=cancellationNoticeHours*60*60*1000;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const baseUrl=()=>require('./brand.cjs').functionsUrl('manageBooking')||'https://europe-west1-artenauta-teatro.cloudfunctions.net/manageBooking';
const valid=(a,token)=>!!a && typeof token==='string' && /^[a-f0-9]{64}$/.test(token) && typeof a.tokenHash==='string' && a.tokenHash===hash(token);
const paid=b=>b?.pagato===true||['paid','manual_paid'].includes(b?.status);
function summary(b,show,now){
 const eventTime=M.millis(show.data),deadline=eventTime-cancellationWindowMs;
 const isPaid=paid(b),cash=b.paymentMethod==='cash'&&['manual_unpaid','manual_paid'].includes(b.status)&&!b.stripeSessionId&&!b.accredito;
 const canCancel=cash&&Number.isFinite(eventTime)&&now<=deadline;
 return {status:'active',venue:require('./brand.cjs').venue,contactUrl:contactUrl(b,show),name:[b.firstName||b.nome,b.lastName||b.cognome].filter(Boolean).join(' '),title:show.titolo||b.showTitle,date:eventTime,seats:b.seats||[],amountTotal:b.amountTotal||0,isPaid,canCancel,deadline,
  payment:isPaid?'Pagamento registrato':cash?'Da pagare in cassa':'Pagamento da verificare con il teatro',
  reason:!cash?'Per modificare questa prenotazione contatta il teatro.':!canCancel?'Il termine per annullare online è scaduto. Contatta il teatro.':'Puoi annullare tutti o alcuni dei posti di questa prenotazione fino a '+cancellationNoticeHours+' ore prima dello spettacolo.'+(isPaid?' Il pagamento resta registrato: non viene emesso alcun rimborso automatico.':''),
  revision:hash(JSON.stringify({showId:b.showId,title:show.titolo,eventTime,seats:b.seats,amount:b.amountTotal,status:b.status,paid:isPaid,method:b.paymentMethod,accredito:!!b.accredito}))};
}
async function ensureManagementLink(db,id){
 M.id(id);const accessRef=db.collection('bookingManagementAccess').doc(id),bookingRef=db.collection('prenotazioni').doc(id);
 const fresh=crypto.randomBytes(32).toString('hex');
 const token=await db.runTransaction(async tx=>{
  const [a,b]=await tx.getAll(accessRef,bookingRef);if(!b.exists)throw new Error('Prenotazione non disponibile');
  const access=a.data();if(access?.status==='cancelled')throw new Error('Prenotazione annullata');
  if(access?.token)return access.token;
  M.id(b.data().showId);
  tx.set(accessRef,{token:fresh,tokenHash:hash(fresh),showId:b.data().showId,status:'active',createdAt:FieldValue.serverTimestamp()});return fresh;
 });
 return `${baseUrl()}?id=${encodeURIComponent(id)}&token=${token}`;
}
function makeManagement({db,store,now=Date.now}){
 const refs=id=>({a:db.collection('bookingManagementAccess').doc(M.id(id)),b:db.collection('prenotazioni').doc(id),r:db.collection('attendanceRequests').doc(id),email:db.collection('emailJobs').doc(id)});
 async function read(id,token){
  const {a,b}=refs(id);
  return db.runTransaction(async tx=>{
   const [as,bs]=await tx.getAll(a,b),access=as.data();if(!valid(access,token))throw new Error('Link non valido');
   if(access.status==='cancelled')return {status:'cancelled'};
   if(!bs.exists)return {status:'unavailable'};
   const booking=bs.data();if(booking.showId!==access.showId)return {status:'unavailable'};
   const show=await tx.get(db.collection('spettacoli').doc(M.id(booking.showId)));if(!show.exists)return {status:'unavailable'};
   return summary(booking,show.data(),now());
  });
 }
 async function cancel(id,token,revision,requested){
  const {a,b,r,email}=refs(id);const initial=(await a.get()).data();if(!valid(initial,token))throw new Error('Link non valido');
  if(initial.status==='cancelled')return {status:'cancelled'};
  return store.mutate(initial.showId,[a,b,r],ctx=>{
   const [access,booking,attendance]=ctx.docs;
   if(!valid(access,token))throw new Error('Link non valido');
   if(access.status==='cancelled')return {status:'cancelled'};
   if(!booking||booking.showId!==access.showId)return {status:'unavailable'};
   const current=summary(booking,ctx.show,now());
   if(!current.canCancel)return {...current,blocked:true};
   if(revision!==current.revision)return {...current,changed:true};
   const seats=current.seats.map(String);
   const selected=requested===undefined ? seats : requested;
   if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length||
      selected.some(seat=>typeof seat!=='string'||!seats.includes(seat)))return {...current,invalidSelection:true};
   const freed=seats.filter(seat=>selected.includes(seat));
   const remaining=seats.filter(seat=>!selected.includes(seat));
   for(const seat of freed){
    const claim=ctx.claims[seat];
    if(claim?.type!=='booking'||claim.id!==id)throw Error('Disponibilità cambiata');
    delete ctx.claims[seat];
   }
   const partial=remaining.length>0;
   const eventId=partial?hash(JSON.stringify([id,revision,freed])):id;
   const cancelledAtMs=now();
   const keepPrice=priceSubset(booking,remaining);
   const cancelled={...booking,...priceSubset(booking,freed),seats:freed,posto:freed[0],amountTotal:(booking.amountTotal||0)-keepPrice.amountTotal};
   const kept={...booking,...keepPrice,seats:remaining,posto:remaining[0]||null};
   if(partial){
    ctx.set(b,kept);
    if(attendance)ctx.set(r,{...attendance,seats:remaining});
   }else{
    ctx.delete(b);ctx.delete(email);
    ctx.set(a,{...access,status:'cancelled',cancelledAtMs});
    if(attendance){const {expiresAtMs,...rest}=attendance;ctx.set(r,{...rest,status:'cancelled',cancelledAtMs});}
   }
   const event={bookingId:id,showId:access.showId,booking:cancelled,remainingSeats:remaining,cancelledAtMs};
   ctx.set(db.collection('bookingCancellations').doc(eventId),{...event,reason:'customer_request',retainedAmountTotal:paid(booking)?cancelled.amountTotal:0,refundStatus:'not_issued'});
   ctx.set(db.collection('cancellationEmailJobs').doc(eventId),{...event,show:ctx.show,status:'pending',attempts:0,nextAttemptAtMs:cancelledAtMs});
   return partial?{...summary(kept,ctx.show,now()),freed}:{status:'cancelled'};
  });
 }
 return {read,cancel};
}
module.exports={ensureManagementLink,makeManagement,summary};
