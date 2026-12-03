const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {getApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,Timestamp}=require('firebase-admin/firestore');
const Stripe=require('stripe');
const {ticketPrice}=require('../ticket-pricing.cjs');
const {officialLayoutId}=require('../model.cjs');
const enabled=Boolean(process.env.FIRESTORE_EMULATOR_HOST);
let backend,db;
before(()=>{
  if(!enabled)return;
  process.env.GCLOUD_PROJECT='demo-artenauta-booking';
  process.env.STRIPE_SECRET_KEY='sk_test_local_fixture';
  process.env.STRIPE_WEBHOOK_SECRET='whsec_local_fixture';
  process.env.ENABLE_EMAILS='false';
  backend=require('../index.js');db=getFirestore();
});
after(async()=>{if(enabled)await deleteApp(getApp());});
const scenario=(name,fn)=>test(name,{skip:!enabled},fn);
function call(name,data,admin=true){
  const auth=admin?{uid:'test-admin',token:{admin:true}}:undefined;
  if(name==='adminAddBooking')data={...data,data:{seatMapKey:officialLayoutId,...data.data}};
  else if(['createCheckoutSession','createCashReservation','adminSetSeatBlocked'].includes(name))data={seatMapKey:officialLayoutId,...data};
  return backend[name].run({data,auth});
}
async function show(){
  const id=crypto.randomUUID();
  await call('adminSaveShow',{id,data:{titolo:'Fixture',data:'2099-01-01',prezzoBase:1200,onlineBookingLimit:null}});
  return id;
}
async function event(session,type='checkout.session.completed',validSignature=true){
  const rawBody=Buffer.from(JSON.stringify({id:'evt_'+crypto.randomUUID(),object:'event',type,data:{object:session}}));
  const stripe=new Stripe('sk_test_local_fixture');
  const signature=stripe.webhooks.generateTestHeaderString({payload:rawBody.toString(),secret:validSignature?process.env.STRIPE_WEBHOOK_SECRET:'wrong'});
  const response={code:200,status(code){this.code=code;return this;},send(body){this.body=body;return this;},json(body){this.body=body;return this;}};
  await backend.stripeWebhook({method:'POST',rawBody,headers:{'stripe-signature':signature}},response);
  return response;
}
async function hold(legacy=false){
  const showId=await show(),lockId=crypto.randomUUID(),sessionId='cs_test_'+crypto.randomUUID().replaceAll('-','');
  const quote=legacy?{amountTotal:1200}:ticketPrice(1200,1,'online');
  await db.collection('blocchiPosti').doc(lockId).set({showId,seats:['A1'],status:'pending',sessionId,...quote,customer:{firstName:'Test',lastName:'Local',email:'test@example.com',phone:'000'}});
  await db.collection('seatState').doc(showId).delete(); // Fixture bootstrap from legacy data.
  return {id:sessionId,metadata:{showId,lockId},status:'complete',payment_status:'paid',currency:'eur',amount_total:quote.amountTotal};
}
scenario('backend: unauthenticated users cannot perform admin mutations',async()=>{
  for(const name of ['adminSaveShow','adminRequestCashAttendance','adminListAttendanceRequests','adminRevokeAttendanceRequest'])await assert.rejects(call(name,{id:'denied',data:{}},false),error=>error.code==='permission-denied');
});
scenario('backend: admin add, payment split and seat removal remain atomic and preserve totals',async()=>{
  const showId=await show(),id=crypto.randomUUID();
  await call('adminAddBooking',{id,data:{showId,seats:['A1','A2'],status:'manual_unpaid',amountTotal:2400}});
  await call('adminSetSeatPayment',{id,seat:'A1',status:'manual_paid'});
  const bookings=await db.collection('prenotazioni').where('showId','==',showId).get();
  assert.equal(bookings.size,2);
  assert.equal(bookings.docs.reduce((sum,d)=>sum+d.data().amountTotal,0),2400);
  assert.deepEqual((await db.collection('showAvailability').doc(showId).get()).data().reservedSeats,['A1','A2']);
  await call('adminRemoveSeat',{id,seat:'A2'});
  assert.deepEqual((await db.collection('showAvailability').doc(showId).get()).data().reservedSeats,['A1']);
});
scenario('backend: concurrent admin additions cannot double-book a seat',async()=>{
  const showId=await show();
  const results=await Promise.allSettled([1,2].map(()=>call('adminAddBooking',{id:crypto.randomUUID(),data:{showId,seats:['A1'],status:'manual_unpaid'}})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
});
scenario('backend: reconciliation pages past unresolved sessions without scanning every show',async()=>{
  const showId=await show();
  for(let i=0;i<6;i++)await db.collection('blocchiPosti').doc(crypto.randomUUID()).set({showId,status:'pending',expiresAt:Timestamp.fromMillis(Date.now()+60000)});
  const first=await call('reconcileCheckouts',{showId});
  assert.equal(first.checked,5);assert.equal(first.unresolved.length,5);assert.ok(first.nextCursor);
  const second=await call('reconcileCheckouts',{showId,afterId:first.nextCursor});
  assert.equal(second.checked,1);assert.equal(second.nextCursor,null);
  assert.equal(first.unresolved.includes(second.unresolved[0]),false);
});
scenario('webhook: signature is required and no booking is written on invalid amount',async()=>{
  const session=await hold();
  assert.equal((await event(session,undefined,false)).code,400);
  assert.equal((await event({...session,amount_total:1})).code,500);
  assert.equal((await db.collection('prenotazioni').doc(session.id).get()).exists,false);
});
scenario('webhook: duplicate payment events create one booking and do not rewrite availability',async()=>{
  const session=await hold();
  assert.equal((await event(session)).code,200);
  const ref=db.collection('showAvailability').doc(session.metadata.showId),first=await ref.get();
  assert.deepEqual(first.data().reservedSeats,['A1']);
  assert.deepEqual(first.data().lockedSeats,[]);
  assert.equal((await event(session)).code,200);
  assert.equal((await ref.get()).updateTime.toMillis(),first.updateTime.toMillis());
  assert.equal((await call('getCheckoutStatus',{sessionId:session.id},false)).status,'confirmed');
  const booking=(await db.collection('prenotazioni').doc(session.id).get()).data();
  assert.equal(booking.amountTotal,1250);
  assert.equal(booking.originalUnitPriceCents,1200);
});
scenario('webhook preserves the agreed amount of a checkout started before the price change',async()=>{
  const session=await hold(true);
  assert.equal((await event(session)).code,200);
  assert.equal((await db.collection('prenotazioni').doc(session.id).get()).data().amountTotal,1200);
});
scenario('webhook: signed expiration releases a hold, while repeated expiration is harmless',async()=>{
  const session={...await hold(),status:'expired',payment_status:'unpaid'};
  assert.equal((await event(session,'checkout.session.expired')).code,200);
  assert.deepEqual((await db.collection('showAvailability').doc(session.metadata.showId).get()).data().lockedSeats,[]);
  assert.equal((await event(session,'checkout.session.expired')).code,200);
  assert.equal((await db.collection('prenotazioni').doc(session.id).get()).exists,false);
});


scenario('box office sends exclusively to supplied spectator once and skips absent email',async()=>{
  const showId=await show(),id=crypto.randomUUID();
  const old={...process.env},previousFetch=global.fetch,calls=[];
  Object.assign(process.env,{ENABLE_EMAILS:'true',BREVO_API_KEY:'fixture',BREVO_SENDER_EMAIL:'sender@example.com',ADMIN_NOTIFICATION_EMAIL:'staff@example.com'});
  global.fetch=async(url,opts)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');calls.push(JSON.parse(opts.body));return {ok:true};};
  try {
    const request={id,data:{showId,seats:['A1'],email:' spectator@example.com ',status:'manual_paid',amountTotal:1200}};
    await call('adminAddBooking',request);
    await call('adminAddBooking',request);
    await call('adminAddBooking',{id:crypto.randomUUID(),data:{showId,seats:['A2'],status:'manual_unpaid'}});
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0].to,[{email:'spectator@example.com'}]);
    assert.match(calls[0].htmlContent,/Pagamento ricevuto al botteghino/);
    assert.match(calls[0].htmlContent,/12,00/);
    assert.doesNotMatch(calls[0].htmlContent,/11,50/);
    const job=(await db.collection('emailJobs').doc(id).get()).data();
    assert.equal(job.customerSent,true);assert.equal(job.notifyAdmin,false);
  } finally {
    global.fetch=previousFetch;
    for(const key of ['ENABLE_EMAILS','BREVO_API_KEY','BREVO_SENDER_EMAIL','ADMIN_NOTIFICATION_EMAIL'])if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];
  }
});

scenario('auditorium ticket pickup is per seat, admin-only, independent of payment',async()=>{const showId=crypto.randomUUID(),id=crypto.randomUUID();await call('adminSaveShow',{id:showId,data:{titolo:'Prova Auditorium',data:'2099-01-01',prezzoBase:1500}});await call('adminAddBooking',{id,data:{showId,seats:['C15','C16'],status:'manual_unpaid',amountTotal:3000}});await assert.rejects(call('adminSetTicketCollected',{id,seat:'C15',collected:true},false));await call('adminSetTicketCollected',{id,seat:'C15',collected:true});const ref=db.collection('prenotazioni').doc(id);assert.equal((await ref.get()).data().status,'manual_unpaid');assert.deepEqual((await ref.get()).data().ticketCollectedSeats,{C15:true});await call('adminSetTicketCollected',{id,seat:'C15',collected:false});assert.equal((await ref.get()).data().ticketCollectedSeats.C15,false);await assert.rejects(call('adminSetTicketCollected',{id,seat:'C17',collected:true}));});

scenario('backend: online closure blocks spectators but allows admin booking for every performance',async()=>{
 process.env.CHECKOUT_SUCCESS_URL='http://localhost/success';
 process.env.CHECKOUT_CANCEL_URL='http://localhost/cancel';
 for(const [title,seat] of [['Diana chiuso','A1'],['Prova Auditorium chiuso','C15']]){
  const showId=crypto.randomUUID(),id=crypto.randomUUID();
  await call('adminSaveShow',{id:showId,data:{titolo:title,data:'2099-01-01',prezzoBase:1200,prenotazioniChiuse:true,onlineBookingLimit:0}});
  const data={showId,seats:[seat],status:'manual_unpaid',amountTotal:1200};
  await assert.rejects(call('adminAddBooking',{id,data},false),e=>e.code==='permission-denied');
  const input={showId,seats:[seat],requestId:crypto.randomUUID(),customer:{firstName:'Test',lastName:'Fixture',email:'test@example.com',phone:'000'}};
  for(const name of ['createCashReservation','createCheckoutSession'])await assert.rejects(call(name,input,false),/chiuse/);
  await call('adminAddBooking',{id,data});
  assert.deepEqual((await db.collection('showAvailability').doc(showId).get()).data().reservedSeats,[seat]);
  await assert.rejects(call('adminAddBooking',{id:crypto.randomUUID(),data}),/disponibile/);
 }
});

scenario('backend: admin payment email pricing distinguishes online and cash without double discounts',async()=>{
 const showId=await show();
 for(const [status,seats,amount,method] of [['paid',['A1','A2'],2500,'online'],['manual_paid',['A3','A4'],2400,'cash'],['manual_unpaid',['A5','A6'],2400,'cash']]){
  const id=crypto.randomUUID();await call('adminAddBooking',{id,data:{showId,seats,status,amountTotal:9999,email:'test@example.com'}});
  const b=(await db.collection('prenotazioni').doc(id).get()).data();assert.equal(b.amountTotal,amount);assert.equal(b.paymentMethod,method);
  const job=(await db.collection('emailJobs').doc(id).get()).data();assert.equal(job.notifyAdmin,false);
 }
});

scenario('backend: map status changes keep the other seats and convert only the selected seat',async()=>{
  const showId = await show(), id = crypto.randomUUID();
  await call('adminAddBooking', {id,data:{showId,seats:['A1','A2'],status:'manual_unpaid'}});
  await assert.rejects(call('adminSetSeatPayment',{id,seat:'A1',status:'credit'},false), {code:'permission-denied'});
  await call('adminSetSeatPayment', {id,seat:'A1',status:'credit'});
  const bookings = db.collection('prenotazioni');
  const snapshot = await bookings.where('showId','==',showId).get();
  const changed = snapshot.docs.find(doc => doc.data().seats.includes('A1')).ref;
  assert.deepEqual((await bookings.doc(id).get()).data().seats,['A2']);
  assert.equal((await bookings.doc(id).get()).data().amountTotal,1200);

  const credit = (await changed.get()).data();
  assert.equal(credit.accredito,true);
  assert.equal(credit.pagato,false);
  assert.equal(credit.amountTotal,0);
  for (const [status, paymentMethod, amountTotal] of [
    ['manual_paid','cash',1200], ['paid','online',1250], ['manual_unpaid','cash',1200],
  ]) {
    await call('adminSetSeatPayment', {id:changed.id,seat:'A1',status});
    const booking = (await changed.get()).data();
    assert.equal(booking.status,status);
    assert.equal(booking.accredito,false);
    assert.equal(booking.paymentMethod,paymentMethod);
    assert.equal(booking.amountTotal,amountTotal);
    const availability = (await db.collection('showAvailability').doc(showId).get()).data();
    assert.deepEqual(availability.reservedSeats,['A1','A2']);
    assert.equal(availability.onlinePaidBookingsCount,status==='paid'?1:0);
  }
  assert.equal((await bookings.doc(id).get()).data().status,'manual_unpaid');
});

scenario('Diana admin can block and release free seats and cannot block a reservation',async()=>{
 const showId=await show(),id=crypto.randomUUID();
 const input={showId,seat:'A1',blocked:true};
 await assert.rejects(call('adminSetSeatBlocked',input,false),{code:'permission-denied'});
 await call('adminSetSeatBlocked',input);
 const availability=db.collection('showAvailability').doc(showId);
 assert.deepEqual((await availability.get()).data().blockedSeats,['A1']);
 await assert.rejects(call('adminAddBooking',{id,data:{showId,seats:['A1'],status:'manual_unpaid'}}),/disponibile/);
 await call('adminSetSeatBlocked',{...input,blocked:false});
 assert.deepEqual((await availability.get()).data().reservedSeats,[]);
 await call('adminAddBooking',{id,data:{showId,seats:['A1'],status:'manual_unpaid'}});
 await assert.rejects(call('adminSetSeatBlocked',input),/prenotato/);
});
scenario('Diana settings keep notification addresses separate from the public poster',async()=>{
 const input={poster:'data:image/jpeg;base64,ABC=',companyEmail:'company@example.com',boxOfficeEmail:'diana@example.com'};
 await assert.rejects(call('adminSaveSiteSettings',input,false),{code:'permission-denied'});
 await call('adminSaveSiteSettings',input);
 assert.deepEqual(await call('adminGetSiteSettings',{}),input);
 assert.deepEqual((await db.collection('sitePublic').doc('rassegna').get()).data(),{poster:input.poster});
});

scenario('Diana: joins the official map only on new dates or when an existing date is empty',async()=>{
  const current=await show();
  assert.equal((await db.collection('spettacoli').doc(current).get()).data().seatMapKey,officialLayoutId);
  const sample={titolo:'Data precedente',data:'2099-01-01',prezzoBase:1200};
  const occupied=crypto.randomUUID(), empty=crypto.randomUUID();
  await db.collection('spettacoli').doc(occupied).set(sample);
  await db.collection('spettacoli').doc(empty).set(sample);
  await call('adminAddBooking',{id:crypto.randomUUID(),data:{seatMapKey:'diana-demo',showId:occupied,seats:['A1'],status:'manual_unpaid'}});
  await assert.rejects(call('adminSaveShow',{id:occupied,data:{seatMapKey:officialLayoutId}}),/prenotazioni/);
  await call('adminSaveShow',{id:empty,data:{seatMapKey:officialLayoutId}});
  await assert.rejects(call('adminAddBooking',{id:crypto.randomUUID(),data:{seatMapKey:'diana-demo',showId:empty,seats:['A1'],status:'manual_unpaid'}}),/piantina è cambiata/);
  await call('adminAddBooking',{id:crypto.randomUUID(),data:{showId:empty,seats:['A0','L-PMR3','Z10'],status:'manual_unpaid'}});
  assert.deepEqual((await db.collection('showAvailability').doc(empty).get()).data().reservedSeats,['A0','L-PMR3','Z10']);
});
