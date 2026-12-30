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
  for(const name of ['adminSaveShow','adminRequestCashAttendance','adminQueueCashAttendance','adminListAttendanceRequests','adminRevokeAttendanceRequest'])await assert.rejects(call(name,{id:'denied',data:{}},false),error=>error.code==='permission-denied');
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

scenario('public suspension: partial updates preserve bookings and allow staff to add subscribers and guests',async()=>{
  process.env.CHECKOUT_SUCCESS_URL='http://localhost/success';
  process.env.CHECKOUT_CANCEL_URL='http://localhost/cancel';
  const [first,second]=[crypto.randomUUID(),crypto.randomUUID()];
  const state=async id=>(await db.collection('spettacoli').doc(id).get()).data();
  const suspend=(id,closed)=>call('adminSaveShow',{id,data:{prenotazioniChiuse:closed,prenotazioniChiuseAt:closed?new Date().toISOString():null}});
  for(const id of [first,second])await call('adminSaveShow',{id,data:{titolo:'Prova '+id,data:'2099-01-02',prezzoBase:1200,prenotazioniChiuse:false}});
  const guest=seat=>call('adminAddBooking',{id:crypto.randomUUID(),data:{showId:first,seats:[seat],status:'manual_unpaid'}});
  await guest('A1');
  await suspend(first,true);
  assert.equal((await state(second)).prenotazioniChiuse,false);
  await suspend(second,true);
  const input={showId:first,seats:['A3'],requestId:crypto.randomUUID(),customer:{firstName:'Test',lastName:'Fixture',email:'test@example.com',phone:'000'}};
  for(const name of ['createCashReservation','createCheckoutSession'])await assert.rejects(call(name,input,false),/chiuse/);
  const profile={id:crypto.randomUUID(),firstName:'Anna',lastName:'Test',active:true,preferredSeat:'A5'};
  await call('adminSaveSubscriber',profile);
  try{
    await call('adminAssignSubscriber',{id:profile.id,showId:first,seat:'A5'});
    await guest('A2');
    await suspend(first,false);
    assert.equal((await state(first)).prenotazioniChiuseAt,null);
    assert.equal((await state(second)).prenotazioniChiuse,true);
    await call('createCashReservation',input,false);
    const availability=(await db.collection('showAvailability').doc(first).get()).data();
    assert.deepEqual(availability.subscriberSeats,['A5']);
    for(const seat of ['A1','A2','A3'])assert.ok(availability.reservedSeats.includes(seat));
  }finally{await call('adminSaveSubscriber',{...profile,active:false});}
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
  await db.collection('prenotazioni').doc(crypto.randomUUID()).set({showId:occupied,seats:['A1'],status:'manual_unpaid'});
  await assert.rejects(call('adminSaveShow',{id:occupied,data:{seatMapKey:officialLayoutId}}),/prenotazioni/);
  await call('adminSaveShow',{id:empty,data:{seatMapKey:officialLayoutId}});
  await assert.rejects(call('adminAddBooking',{id:crypto.randomUUID(),data:{seatMapKey:'diana-demo',showId:empty,seats:['A1'],status:'manual_unpaid'}}),/piantina è cambiata/);
  await call('adminAddBooking',{id:crypto.randomUUID(),data:{showId:empty,seats:['A0','L-PMR3','Z10'],status:'manual_unpaid'}});
  assert.deepEqual((await db.collection('showAvailability').doc(empty).get()).data().reservedSeats,['A0','L-PMR3','Z10']);
});

scenario('subscribers: reserve preferred seats, move replicas atomically, and release after confirmation',async()=>{
  const id=crypto.randomUUID(), title='Rassegna '+id, createDate=async(day,reserveSubscribers=false)=>{
    const showId=crypto.randomUUID();await call('adminSaveShow',{id:showId,data:{titolo:title,data:'2099-01-'+day,prezzoBase:1200,reserveSubscribers}});return showId;
  };
  const profile={id,firstName:'Ada',lastName:'Verdi',active:true,preferredSeat:'A0',phone:'3310000000',email:'ada@example.com'};
  await assert.rejects(call('adminSaveSubscriber',profile,false),{code:'permission-denied'});
  await call('adminSaveSubscriber',profile);
  const first=await createDate('12',true), second=await createDate('13');
  const snapshot=async showId=>(await db.collection('showAvailability').doc(showId).get()).data();
  assert.deepEqual((await snapshot(first)).subscriberSeats,['A0']);
  await call('adminSetSeatBlocked',{showId:second,seat:'Z10',blocked:true});
  const move={id,showId:second,seat:'Z10',previousShowId:first,previousSeat:'A0'};
  await assert.rejects(call('adminAssignSubscriber',move),/disponibile/);
  assert.deepEqual((await snapshot(first)).subscriberSeats,['A0']);
  await call('adminSetSeatBlocked',{showId:second,seat:'Z10',blocked:false});
  await call('adminAssignSubscriber',move);
  assert.deepEqual((await snapshot(first)).subscriberSeats,[]);
  assert.deepEqual((await snapshot(second)).subscriberSeats,['Z10']);
  const booking=(await db.collection('prenotazioni').where('showId','==',second).get()).docs[0];
  assert.equal(booking.data().amountTotal,0);assert.equal(booking.data().email,profile.email);
  assert.equal((await db.collection('emailJobs').doc(booking.id).get()).exists,false);
  await assert.rejects(call('adminDeleteBooking',{id:booking.id}),/Abbonati/);
  await assert.rejects(call('adminRemoveSubscriber',{id,expectedSeats:{}}),/cambiati/);
  await call('adminRemoveSubscriber',{id,expectedSeats:{[second]:'Z10'}});
  assert.deepEqual((await snapshot(second)).subscriberSeats,[]);
  assert.equal((await db.collection('subscribers').doc(id).get()).exists,false);
});

scenario('custom rates are configurable, priced per seat and retained after editing the show',async()=>{
  const showId=await show(),student='reduced-'+crypto.randomUUID();
  const customer={firstName:'Test',lastName:'Local',email:'test@example.com',phone:'39000000000'};
  const junior={id:'under25',label:'Under 18',priceCents:1000,requirement:'Documento per chi ha meno di 18 anni'};
  const other={id:student,label:'Allievi',priceCents:800,requirement:'Tessera del corso'};
  await call('adminSaveShow',{id:showId,data:{prezzoBase:1500,riduzioniAttive:true,integrazioneRidotti:true,tariffeRidotte:[junior,other]}});
  const data={showId,seats:['A1','A2'],ticketChoices:{A1:'under25',A2:student},customer,requestId:crypto.randomUUID(),expectedReducedTopUpCents:700};
  await assert.rejects(call('createCashReservation',{...data,expectedTotalCents:1801},false),/tariffe sono cambiate/);
  const {bookingId}=await call('createCashReservation',{...data,expectedTotalCents:1800},false);
  await call('adminSaveShow',{id:showId,data:{tariffeRidotte:[junior]}});
  const receipt=await call('getCashReservationStatus',{bookingId},false);
  assert.deepEqual(receipt.ticketGroups.map(group=>group.label),['Under 18','Allievi']);
  await call('adminSetReductionVerified',{id:bookingId,seat:'A2',verified:true});
  const booking=(await db.collection('prenotazioni').doc(bookingId).get()).data();
  assert.equal(booking.seatPrices.A2.reductionVerified,true);
  const {emailParams}=require('../email-payload.cjs');
  assert.match(emailParams(booking,bookingId,'customer',customer.email).reduction_document_notice,/Tessera del corso/);
});

scenario('mixed tariffs are validated and saved per seat, including cash receipts and payment changes',async()=>{
  const showId=await show(),customer={firstName:'Test',lastName:'Local',email:'test@example.com',phone:'39000000000'};
  const data={showId,seats:['A1','A2','A3'],ticketChoices:{A2:'under25',A3:'over65'},customer,requestId:crypto.randomUUID()};
  await assert.rejects(call('createCashReservation',data,false),/tariffa unica/);
  await call('adminSaveShow',{id:showId,data:{prezzoBase:1500,riduzioniAttive:true,prezzoRidotto:1300}});
  await assert.rejects(call('createCashReservation',{...data,expectedTotalCents:4150},false),/tariffe sono cambiate/);
  await assert.rejects(call('createCashReservation',{...data,ticketChoices:{A4:'under25'}},false),/Tariffa o posto/);
  const {bookingId}=await call('createCashReservation',{...data,expectedTotalCents:4100},false);
  assert.equal((await call('createCashReservation',{...data,expectedTotalCents:4100},false)).bookingId,bookingId);
  await assert.rejects(call('createCashReservation',{...data,ticketChoices:{A2:'over65',A3:'over65'}},false),/dati diversi/);
  const receipt=await call('getCashReservationStatus',{bookingId},false);
  assert.equal(receipt.amountTotal,4100);
  assert.deepEqual(receipt.ticketGroups.find(group=>group.label==='Ridotto under 25').seats,['A2']);
  await call('adminSaveShow',{id:showId,data:{prezzoBase:2500,riduzioniAttive:false,prezzoRidotto:null}});
  await call('adminSetSeatPayment',{id:bookingId,seat:'A2',status:'paid'});
  const bookings=(await db.collection('prenotazioni').where('showId','==',showId).get()).docs.map(doc=>doc.data());
  const paid=bookings.find(booking=>booking.status==='paid');
  assert.equal(paid.amountTotal,1350);
  assert.deepEqual(paid.seatPrices.A2,{category:'under25',baseCents:1300,amountCents:1350});
  await call('adminRemoveSeat',{id:bookingId,seat:'A1'});
  const remaining=(await db.collection('prenotazioni').doc(bookingId).get()).data();
  assert.equal(remaining.amountTotal,1300);
  assert.deepEqual(Object.keys(remaining.seatPrices),['A3']);
});

scenario('Stripe groups mixed prices and the webhook preserves them after a tariff edit',async t=>{
  const showId=await show(),requestId=crypto.randomUUID(),id='cs_test_'+crypto.randomUUID().replaceAll('-','');
  await call('adminSaveShow',{id:showId,data:{prezzoBase:1500,riduzioniAttive:true,prezzoRidotto:1300}});
  const checkout=new Stripe('sk_test_local_fixture').checkout.sessions;
  const checkoutCreate=t.mock.method(Object.getPrototypeOf(checkout),'create',
    async ()=>({id,status:'open',url:'https://checkout.stripe.com/test-fixture'}));
  const result=await call('createCheckoutSession',{
    showId,requestId,seats:['A1','A2','A3','A4'],ticketChoices:{A2:'over65',A3:'under25',A4:'under25'},
    expectedTotalCents:5600,customer:{firstName:'Test',lastName:'Local',email:'test@example.com',phone:'39000000000'},
  },false);
  assert.equal(result.url,'https://checkout.stripe.com/test-fixture');
  assert.equal(checkoutCreate.mock.callCount(),1);
  const items=checkoutCreate.mock.calls[0].arguments[0].line_items;
  assert.deepEqual(items.map(item=>[item.price_data.unit_amount,item.quantity]),[[1550,1],[1350,1],[1350,2]]);
  await call('adminSaveShow',{id:showId,data:{prezzoBase:2500,riduzioniAttive:false,prezzoRidotto:null}});
  const session={id,metadata:{showId,lockId:requestId},status:'complete',payment_status:'paid',currency:'eur',amount_total:5600};
  assert.equal((await event(session)).code,200);
  const booking=(await db.collection('prenotazioni').doc(id).get()).data();
  assert.equal(booking.seatPrices.A2.category,'over65');
  assert.equal(booking.seatPrices.A3.amountCents,1350);
  assert.equal(booking.amountTotal,5600);
});

scenario('cash booking needs no presence consent and preserves verified seats and agreed top-ups',async()=>{
  const showId=await show(),customer={firstName:'Test',lastName:'Local',phone:'39000000000',email:'test@example.com'};
  const data={showId,seats:['A1','A2'],customer,requestId:crypto.randomUUID(),ticketChoices:{A2:'under25'}};
  const save=data=>call('adminSaveShow',{id:showId,data});
  await save({prezzoBase:1500,riduzioniAttive:true,prezzoRidotto:1300,integrazioneRidotti:true,modalitaCassa:'conferma'});
  const accepted={...data,expectedReducedTopUpCents:200};
  await assert.rejects(call('createCashReservation',{...accepted,expectedReducedTopUpCents:100},false),/condizioni della riduzione/);
  const {bookingId}=await call('createCashReservation',accepted,false);
  const bookingRef=db.collection('prenotazioni').doc(bookingId);
  let booking=(await bookingRef.get()).data();
  assert.equal(booking.seatPrices.A2.topUpCents,200);
  assert.equal(booking.amountTotal,2800);
  const {emailParams}=require('../email-payload.cjs');
  const params=emailParams(booking,bookingId,'customer',customer.email,{});
  assert.match(params.reduction_document_notice,/documento d’identità/);
  assert.match(params.reduction_document_notice,/2,00/);
  const toggle=(seat,verified,admin=true)=>call('adminSetReductionVerified',{id:bookingId,seat,verified},admin);
  await assert.rejects(toggle('A2',true,false),{code:'permission-denied'});
  await assert.rejects(toggle('A1',true),/biglietto ridotto/);
  await toggle('A2',true);
  assert.equal((await bookingRef.get()).data().seatPrices.A2.reductionVerified,true);
  await toggle('A2',false);
  assert.equal((await bookingRef.get()).data().seatPrices.A2.reductionVerified,false);
  await toggle('A2',true);
  await call('adminSetSeatPayment',{id:bookingId,seat:'A2',status:'manual_paid'});
  const split=(await db.collection('prenotazioni').where('showId','==',showId).get()).docs.map(doc=>doc.data()).find(item=>item.status==='manual_paid');
  assert.equal(split.seatPrices.A2.reductionVerified,true);
  assert.equal(split.seatPrices.A2.topUpCents,200);
  assert.deepEqual(Object.keys((await bookingRef.get()).data().seatPrices),['A1']);
  await save({modalitaCassa:'solo-online',integrazioneRidotti:false});
  await assert.rejects(call('createCashReservation',{...data,requestId:crypto.randomUUID(),seats:['A3'],ticketChoices:{}},false),/richiesto il pagamento online/);
  await call('adminAddBooking',{id:crypto.randomUUID(),data:{showId,seats:['A3'],status:'manual_unpaid'}});
  assert.equal((await call('createCashReservation',accepted,false)).bookingId,bookingId);
});

scenario('box office: staff registrations are atomic per seat and preserve the original quoted prices',async()=>{
  const showId=await show(),id=crypto.randomUUID(),staff='cashier-'+id;
  const auth={uid:staff,token:{}};
  const action=data=>backend.boxOfficeConfirm.run({data:{showId,id,...data},auth});
  const phone='555-0123';
  const email='person@example.test';
  // A booking created before the dedicated view existed.
  await db.collection('prenotazioni').doc(id).set({
    showId,seats:['B1','B2'],status:'manual_unpaid',firstName:'Anna',lastName:'Rossi',
    phone,email,amountTotal:2800,seatPrices:{B1:{baseCents:1500,amountCents:1500},
      B2:{baseCents:1300,amountCents:1300}},
  });
  await db.collection('seatState').doc(showId).delete();
  const board=db.collection('boxOfficeShows').doc(showId).collection('spectators');
  await assert.rejects(backend.boxOfficeOpenShow.run({data:{showId},auth}),{code:'permission-denied'});
  await assert.rejects(action({seat:'B1',action:'both'}),{code:'permission-denied'});
  await db.collection('boxOfficeStaff').doc(staff).set({active:true});
  await backend.boxOfficeOpenShow.run({data:{showId},auth});
  const originalMirror=(await board.doc(id).get()).data();
  assert.equal(originalMirror.firstName,'Anna');
  assert.equal(originalMirror.phone,undefined);
  assert.equal(originalMirror.email,undefined);
  assert.equal(originalMirror.tickets.B1.amountCents,1500);

  const first={seat:'B1',action:'both'};
  await Promise.all([action(first),action(first)]);
  await action({seat:'B2',action:'collect'});
  let docs=(await db.collection('prenotazioni').where('showId','==',showId).get()).docs;
  assert.equal(docs.length,2);
  assert.equal(docs.reduce((sum,row)=>sum+row.data().amountTotal,0),2800);
  const a=docs.find(row=>row.data().seats.includes('B1'));
  const b=docs.find(row=>row.data().seats.includes('B2'));
  assert.equal(a.data().status,'manual_paid');
  assert.equal(a.data().ticketCollectedSeats.B1,true);
  assert.equal(b.data().status,'manual_unpaid');
  assert.equal(b.data().ticketCollectedSeats.B2,true);
  assert.deepEqual((await board.doc(a.id).get()).data().tickets.B1,{amountCents:1500,collected:true});

  await action({seat:'B2',action:'pay'});
  assert.equal((await b.ref.get()).data().ticketCollectedSeats.B2,true);
  await call('adminSetTicketCollected',{id:b.id,seat:'B2',collected:false});
  assert.equal((await board.doc(b.id).get()).data().tickets.B2.collected,false);
  await call('adminRemoveSeat',{id:b.id,seat:'B2'});
  assert.equal((await board.doc(b.id).get()).exists,false);
  await assert.rejects(action({seat:'B2',action:'pay'}),/prenotazione è cambiata/);
  await db.collection('boxOfficeStaff').doc(staff).delete();
  await assert.rejects(action(first),{code:'permission-denied'});
});


scenario('box office: staff can add a cash reservation atomically even when online sales are closed',async()=>{
  const showId=await show(),staff=crypto.randomUUID();
  const auth={uid:staff,token:{}};
  const member=db.collection('boxOfficeStaff').doc(staff);
  await db.collection('spettacoli').doc(showId).update({
    prenotazioniChiuse:true,onlineBookingLimit:0,riduzioniAttive:true,prezzoRidotto:900,integrazioneRidotti:true,
  });
  const data={showId,requestId:crypto.randomUUID(),seatMapKey:officialLayoutId,seats:['A1','A2'],firstName:'Nina',lastName:'Prova',
    email:'nina@example.invalid',phone:'+39 3330000000',paid:true,collected:true,ticketChoices:{A2:'under25'},
    expectedTotalCents:2100,expectedReducedTopUpCents:300};
  const create=(payload=data)=>backend.boxOfficeCreateBooking.run({data:payload,auth});
  await assert.rejects(create(),{code:'permission-denied'});
  await member.set({active:true});
  await assert.rejects(create({...data,expectedTotalCents:2200}),/prezzo è cambiato/);
  const {id}=await create();
  assert.equal((await create()).id,id);
  await assert.rejects(create({...data,lastName:'Altro'}),/richiesta è già/);
  await assert.rejects(create({...data,requestId:crypto.randomUUID()}),/non più disponibile/);
  const booking=(await db.collection('prenotazioni').doc(id).get()).data();
  assert.equal(booking.prenotatoDa,'Botteghino Diana');
  assert.equal(booking.status,'manual_paid');
  assert.equal(booking.onlineFeePerSeatCents,0);
  assert.equal(booking.seatPrices.A2.topUpCents,300);
  assert.deepEqual(booking.ticketCollectedSeats,{A1:true,A2:true});
  const board=db.collection('boxOfficeShows').doc(showId).collection('spectators');
  const mirror=(await board.doc(id).get()).data();
  assert.equal(mirror.lastName,'Prova');
  assert.equal(mirror.tickets.A2.amountCents,900);
  assert.equal(mirror.tickets.A2.collected,true);
  assert.equal(mirror.email,undefined);
  assert.equal(mirror.phone,undefined);
  const publicState=(await db.collection('showAvailability').doc(showId).get()).data();
  assert.deepEqual(publicState.reservedSeats,['A1','A2']);
  assert.equal(publicState.onlinePaidBookingsCount,0);
  const email=(await db.collection('emailJobs').doc(id).get()).data();
  assert.equal(email.notifyAdmin,false);
  assert.equal(email.pending,true);
  const sameSeat=await Promise.allSettled([1,2].map(()=>create({...data,requestId:crypto.randomUUID(),seats:['A3'],
    email:'',ticketChoices:{},expectedTotalCents:1200,expectedReducedTopUpCents:0})));
  assert.equal(sameSeat.filter(result=>result.status==='fulfilled').length,1);
  assert.match(sameSeat.find(result=>result.status==='rejected').reason.message,/non più disponibile/);
  await member.delete();
  await assert.rejects(create(),{code:'permission-denied'});
});

scenario('box office: staff can reverse cash and pickup independently per seat',async()=>{
  const showId=await show(),staff=crypto.randomUUID(),id=crypto.randomUUID();
  const auth={uid:staff,token:{}};
  const member=db.collection('boxOfficeStaff').doc(staff);
  await member.set({active:true});
  await call('adminAddBooking',{id,data:{showId,seats:['A1','A2'],status:'manual_paid',ticketCollectedSeats:{A1:true,A2:true}}});
  const update=(action)=>backend.boxOfficeConfirm.run({data:{showId,id,seat:'A1',action},auth});
  await update('unpay');
  await update('unpay');
  const spectators=db.collection('boxOfficeShows').doc(showId).collection('spectators');
  async function seat(id){
    const rows=(await spectators.get()).docs.map(doc=>doc.data());
    assert.equal(rows.filter(row=>row.tickets[id]).length,1);
    return rows.find(row=>row.tickets[id]);
  }
  assert.equal((await seat('A1')).status,'manual_unpaid');
  assert.equal((await seat('A1')).tickets.A1.collected,true);
  assert.equal((await seat('A2')).status,'manual_paid');
  await update('uncollect');
  assert.equal((await seat('A1')).tickets.A1.collected,false);
  await update('both');
  assert.equal((await seat('A1')).status,'manual_paid');
  assert.equal((await seat('A1')).tickets.A1.collected,true);
  await call('adminAddBooking',{id:'online_'+id,data:{showId,seats:['A3'],status:'paid'}});
  await assert.rejects(backend.boxOfficeConfirm.run({data:{showId,id:'online_'+id,seat:'A3',action:'unpay'},auth}),/solo un pagamento/);
  assert.equal((await seat('A3')).status,'paid');
});

scenario('box office: a payment confirmation cannot change an online transaction into cash',async()=>{
  const showId=await show(),id=crypto.randomUUID();
  await call('adminAddBooking',{id,data:{showId,seats:['C1'],status:'paid'}});
  await call('boxOfficeConfirm',{showId,id,seat:'C1',action:'both'});
  const data=(await db.collection('prenotazioni').doc(id).get()).data();
  assert.equal(data.status,'paid');
  assert.equal(data.amountTotal,1250);
  assert.equal(data.ticketCollectedSeats.C1,true);
});

scenario('calendar: saving or deleting a production issues a small revision in the same commit',async()=>{
  const id=crypto.randomUUID();
  const marker=db.doc('calendarRevisions/'+id);
  await call('adminSaveShow',{id,data:{titolo:'Prova',data:'2099-01-01',prezzoBase:1500,locandinaUrl:'data:image/jpeg;base64,'+'a'.repeat(540000)}});
  const first=(await marker.get()).data();
  assert.deepEqual(Object.keys(first),['changedAt']);
  await call('adminSaveShow',{id,data:{prezzoBase:2000}});
  const second=(await marker.get()).data();
  assert.ok(second.changedAt.toMillis()>=first.changedAt.toMillis());
  await call('adminDeleteShow',{id});
  assert.equal((await db.doc('spettacoli/'+id).get()).exists,false);
  assert.ok((await marker.get()).data().changedAt.toMillis()>=second.changedAt.toMillis());
});

scenario('Diana after start: only staff can add, splitting a payment preserves pickup and seat price',async()=>{
  process.env.CHECKOUT_SUCCESS_URL='http://localhost/success';
  process.env.CHECKOUT_CANCEL_URL='http://localhost/cancel';
  const showId=crypto.randomUUID(),id=crypto.randomUUID();
  await call('adminSaveShow',{id:showId,data:{titolo:'Diana',data:'2020-12-26T19:00:00Z',prezzoBase:1500}});
  const data={showId,seats:['B1','B3'],status:'manual_unpaid'};
  const input={showId,seats:data.seats,requestId:crypto.randomUUID(),customer:{firstName:'Test',lastName:'Fixture',email:'test@example.com',phone:'000'}};
  for(const name of ['createCashReservation','createCheckoutSession'])await assert.rejects(call(name,input,false),/chiuse/);
  await assert.rejects(call('adminAddBooking',{id,data},false),{code:'permission-denied'});
  await call('adminAddBooking',{id,data});
  await call('adminSetTicketCollected',{id,seat:'B1',collected:true});
  await call('adminSetSeatPayment',{id,seat:'B1',status:'manual_paid'});
  const rows=(await db.collection('prenotazioni').where('showId','==',showId).get()).docs.map(d=>d.data());
  assert.equal(rows.length,2);
  const changed=rows.find(b=>b.seats.includes('B1'));
  assert.equal(changed.amountTotal,1500);
  assert.equal(changed.status,'manual_paid');
  assert.deepEqual(changed.ticketCollectedSeats,{B1:true});
  assert.deepEqual(rows.find(b=>b.seats.includes('B3')).ticketCollectedSeats,{});
});

scenario('cash-only accepts web reservations with no online fee and rejects new and repeated checkouts',async()=>{
  process.env.CHECKOUT_SUCCESS_URL='http://localhost/success';
  process.env.CHECKOUT_CANCEL_URL='http://localhost/cancel';
  const showId=await show();
  await call('adminSaveShow',{id:showId,data:{modalitaCassa:'solo-cassa',onlineBookingLimit:0}});
  const input={showId,seats:['A1'],customer:{firstName:'Test',lastName:'Local',phone:'39000000000',email:'guest@example.com'},requestId:crypto.randomUUID()};
  await assert.rejects(call('createCheckoutSession',input,false),/solo in cassa/);
  const lock=db.collection('blocchiPosti').doc(input.requestId);
  assert.equal((await lock.get()).exists,false);
  await lock.set({showId,status:'pending',seats:['A2']});
  await assert.rejects(call('createCheckoutSession',input,false),/solo in cassa/);
  await lock.delete();
  const result=await call('createCashReservation',{...input,expectedTotalCents:1200},false);
  const saved=(await db.collection('prenotazioni').doc(result.bookingId).get()).data();
  assert.equal(saved.amountTotal,1200);
  assert.equal(saved.beyondOnlineLimit,false);
  assert.equal(saved.status,'manual_unpaid');
});
scenario('subscription batches preserve assigned replicas, locked seats and suspended profiles on retries',async()=>{
  const title='Stagione '+crypto.randomUUID(),ids=[];
  for(const date of ['2099-01-03','2099-01-04','2099-02-01']){
    const id=crypto.randomUUID();
    await call('adminSaveShow',{id,data:{titolo:date.includes('02-01')?title+' bis':title,data:date,prezzoBase:1200}});
    ids.push(id);
  }
  const batch=[];
  for(const seat of ['A1','A3','A5','A7']){
    const id=crypto.randomUUID(),preferredSeat=seat==='A7'?'':seat;
    await call('adminSaveSubscriber',{id,firstName:'Test',lastName:seat,preferredSeat,active:seat!=='A5'});
    batch.push({id,preferredSeat,seat});
  }
  const request=async showId=>{
    const data=(await db.collection('spettacoli').doc(showId).get()).data();
    return {showId,batch,expectedSeries:require('../subscribers.cjs').series(data),expectedDateMs:require('../model.cjs').millis(data.data)};
  };
  const submit=async id=>call('adminAssignSubscriber',await request(id));
  await assert.rejects(call('adminAssignSubscriber',await request(ids[0]),false),{code:'permission-denied'});
  await assert.rejects(call('adminAssignSubscriber',{...await request(ids[0]),expectedDateMs:0}),/modificato/);
  await call('adminSetSeatBlocked',{showId:ids[0],seat:'A3',blocked:true});
  const first=await submit(ids[0]);
  assert.equal(first.added,2);
  assert.deepEqual(first.skipped.map(item=>item.id),[batch[1].id,batch[2].id]);
  assert.equal((await submit(ids[0])).added,0);
  assert.equal((await submit(ids[1])).added,1);
  assert.equal((await submit(ids[2])).added,3);
  const summary=async id=>(await db.collection('showAvailability').doc(id).get()).data();
  assert.deepEqual((await summary(ids[0])).subscriberSeats.sort(),['A1','A7']);
  assert.deepEqual((await summary(ids[0])).blockedSeats,['A3']);
  assert.deepEqual((await summary(ids[1])).subscriberSeats,['A3']);
  assert.deepEqual((await summary(ids[2])).subscriberSeats.sort(),['A1','A3','A7']);
  for(const member of batch)await db.collection('subscribers').doc(member.id).update({active:false});
});
