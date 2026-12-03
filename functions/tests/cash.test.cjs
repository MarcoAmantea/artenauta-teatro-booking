const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {getApp,deleteApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {emailParams}=require('../email-payload.cjs');
const enabled=!!process.env.FIRESTORE_EMULATOR_HOST;
let backend,db;
before(()=>{if(!enabled)return;process.env.GCLOUD_PROJECT='demo-artenauta-booking';process.env.ENABLE_EMAILS='false';process.env.STRIPE_SECRET_KEY='sk_test_fixture';process.env.CHECKOUT_SUCCESS_URL='http://localhost/success';process.env.CHECKOUT_CANCEL_URL='http://localhost/cancel';backend=require('../index.js');db=getFirestore();});
after(async()=>{if(enabled)await deleteApp(getApp());});
const call=(name,data)=>backend[name].run({data});
const scenario=(name,fn)=>test(name,{skip:!enabled},fn);
async function fixture(extra={}){const id=crypto.randomUUID();await db.collection('spettacoli').doc(id).set({titolo:id,data:'2099-01-01',prezzoBase:1200,seatMapKey:'diana-official',onlineBookingLimit:0,...extra});return id;}
const request=(showId,seats=['A1'])=>({showId,seats,seatMapKey:'diana-official',requestId:crypto.randomUUID(),customer:{firstName:'Test',lastName:'Fixture',email:'test@example.com',phone:'000'}});
scenario('cash bypasses zero online quota, stays unpaid, queues both emails and retries idempotently',async()=>{
 const showId=await fixture(),input=request(showId,['A1','A2']);
 const first=await call('createCashReservation',input),second=await call('createCashReservation',input);
 assert.equal(first.bookingId,second.bookingId);
 const b=(await db.collection('prenotazioni').doc(first.bookingId).get()).data();
 assert.equal(b.status,'manual_unpaid');assert.equal(b.paymentMethod,'cash');assert.equal(b.amountTotal,2400);assert.equal(b.beyondOnlineLimit,true);
 const a=(await db.collection('showAvailability').doc(showId).get()).data();assert.equal(a.onlinePaidBookingsCount,0);assert.equal(a.onlineBookingRemaining,0);assert.deepEqual(a.reservedSeats,['A1','A2']);
 const job=(await db.collection('emailJobs').doc(first.bookingId).get()).data();assert.equal(job.customerSent,false);assert.equal(job.companySent,false);assert.equal(job.boxOfficeSent,false);assert.equal(job.notifyAdmin,true);
 await assert.rejects(call('createCheckoutSession',request(showId,['A3'])),/Limite vendite online/);
 await assert.rejects(call('createCashReservation',{...input,seats:['A3']}),/dati diversi/);
 const receipt=await call('getCashReservationStatus',{bookingId:first.bookingId});assert.equal(receipt.status,'confirmed');assert.equal(receipt.email,undefined);
 await db.collection('prenotazioni').doc(first.bookingId).delete();await assert.rejects(call('createCashReservation',input),/annullata/);
});
scenario('cash cannot double book, use Stripe holds, or bypass explicit closure and past dates',async()=>{
 const showId=await fixture();const results=await Promise.allSettled([call('createCashReservation',request(showId)),call('createCashReservation',request(showId))]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const held=await fixture();await db.collection('blocchiPosti').doc(crypto.randomUUID()).set({showId:held,seats:['A1'],status:'pending'});
 await assert.rejects(call('createCashReservation',request(held)),/disponibile/);
 for(const extra of [{prenotazioniChiuse:true},{attivo:false},{data:'2000-01-01'}])await assert.rejects(call('createCashReservation',request(await fixture(extra))),/chiuse/);
});
scenario('cash does not consume online quota when within limit',async()=>{
 const showId=await fixture({onlineBookingLimit:5});const result=await call('createCashReservation',request(showId));
 assert.equal((await db.collection('prenotazioni').doc(result.bookingId).get()).data().beyondOnlineLimit,false);
 assert.equal((await db.collection('showAvailability').doc(showId).get()).data().onlineBookingRemaining,5);
});
test('email payload distinguishes customer, company, beyond limit and unchanged online text',()=>{
 const b={paymentMethod:'cash',beyondOnlineLimit:true,showTitle:'Prova',seats:['A3','A4'],amountTotal:2400};
 const user=emailParams(b,'id','customer','user@example.com'),admin=emailParams(b,'id','admin','admin@example.com');
 assert.match(user.booking_status,/48 ore/);assert.equal(user.metodo_pagamento,'In Cassa');assert.match(admin.oggetto_email,/Pagamento in Cassa - Prenotazione Oltre Limite Online/);
 assert.equal(emailParams({...b,paymentMethod:'online'},'id','customer','x').booking_status,'Confermata');
});



scenario('auditorium cash uses row seats, rejects unknown seats, and prevents duplicates',async()=>{
 const showId=await fixture({titolo:'Gala Auditorium'});
 const result=await call('createCashReservation',request(showId,['C15','C16']));
 const b=(await db.collection('prenotazioni').doc(result.bookingId).get()).data();
 assert.deepEqual(b.seats,['C15','C16']);assert.equal(b.amountTotal,2400);assert.equal(b.originalUnitPriceCents,1200);assert.equal(b.paymentMethod,'cash');
 await assert.rejects(call('createCashReservation',request(showId,['C15'])),/disponibile/);
 await assert.rejects(call('createCashReservation',request(showId,['1'])),/validi/);
 await assert.rejects(call('createCashReservation',request(showId,['B31'])),/validi/);
 await assert.rejects(call('createCheckoutSession',request(showId,['C17'])),/Limite/);
});

