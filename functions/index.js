'use strict';
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const {setGlobalOptions}=require('firebase-functions/v2');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,Timestamp,FieldValue,FieldPath}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const {officeShow,officeMember,spectatorRecord,officeBooking}=require('./box-office.cjs');
const Stripe=require('stripe');
const crypto=require('node:crypto');
const {HOLD_MS,deadline,makeLifecycle}=require('./checkout-lifecycle.cjs');
const M=require('./model.cjs');
const {ticketPrice,isReduced,validateTariffs,normalizeChoices,priceSeats,priceSubset,ticketGroups}=require('./ticket-pricing.cjs');
const {cancellationNoticeHours}=require('./booking-policy.json');
const {makeStore}=require('./store.cjs');
const {membershipService,series}=require('./subscribers.cjs');
const {deliverEmail}=require('./email.cjs');
const settings=require('./site-settings.cjs');
const {publishScheduled}=require('./editorial-schedule.cjs');
initializeApp();
const db=getFirestore();

const store=makeStore(db,FieldValue);
const subscribers=membershipService(db,store,FieldValue);
setGlobalOptions({region:'europe-west1',minInstances:0,maxInstances:2,cpu:'gcf_gen1',memory:'256MiB',concurrency:1,timeoutSeconds:60});
const allowBooking=require('./booking-throttle.cjs').bookingThrottle();
function checkBookingRate(customer,requestId,showId){
  if(!allowBooking(customer,requestId,showId)){
    throw new HttpsError('resource-exhausted','Troppi tentativi ravvicinati. Attendi un minuto e riprova.');
  }
}
const publicOptions={enforceAppCheck:process.env.ENFORCE_APP_CHECK==='true'};
const getStripe=()=>{
  if(!process.env.STRIPE_SECRET_KEY) M.fail('Pagamento non configurato');
  return new Stripe(process.env.STRIPE_SECRET_KEY,{timeout:15000,maxNetworkRetries:1});
};
const ref=(table,id)=>db.collection(table).doc(M.id(id));
const requireAdmin=request=>{if(request.auth?.token?.admin!==true)throw new HttpsError('permission-denied','Accesso amministratore richiesto');};
// Editorial administrators can clean media only while they are still editors.
function requireEditorialAdmin(request){
  const claims=request.auth?.token;
  if(claims?.siteEditor===true&&claims.editorialAdmin===true)return;
  requireAdmin(request);
}
const emailOptions={secrets:['BREVO_API_KEY']};
const stripeOptions={secrets:['STRIPE_SECRET_KEY']};
const checkoutEmailOptions={secrets:[...emailOptions.secrets,...stripeOptions.secrets]};
const callable=(handler,isAdmin=false,options={},authorize=requireAdmin)=>onCall({...(isAdmin?{}:publicOptions),...options},async request=>{
  if(isAdmin)authorize(request);
  try{return await handler(request.data || {},request);}
  catch(error){if(error instanceof HttpsError)throw error;throw new HttpsError('failed-precondition',error.message || 'Operazione non disponibile');}
});
const cleanupEditorialFiles=require('./editorial-cleanup.cjs').makeCleanup({
  db,bucket:()=>require('firebase-admin/storage').getStorage().bucket(),
  timestamp:()=>FieldValue.serverTimestamp()
});
exports.cleanupEditorialFiles=callable(data=>cleanupEditorialFiles(data),true,{maxInstances:1},requireEditorialAdmin);

function putBooking(ctx,bookingRef,data) {
  const booking=M.normalizeBooking(data);
  M.seatsForShow(ctx.show,booking.seats);
  M.assertLayoutCompatible(ctx.show,ctx.claims);
  M.release(ctx.claims,'booking',bookingRef.id);
  M.assign(ctx.claims,booking.seats,{type:'booking',id:bookingRef.id,online:booking.status==='paid'});
  ctx.set(bookingRef,{...booking,posto:booking.seats[0]});
}
async function withBooking(id,operation,{allowSubscriber=false}={}) {
  const bookingRef=ref('prenotazioni',id),snapshot=await bookingRef.get();
  if(!snapshot.exists)M.fail('Prenotazione inesistente');
  return store.mutate(snapshot.data().showId,[bookingRef],ctx=>{
    if(!ctx.docs[0])M.fail('Prenotazione già rimossa');
    if(ctx.docs[0].subscriberId && !allowSubscriber)M.fail('Gestisci questo posto nella sezione Abbonati.');
    return operation(ctx,bookingRef,M.normalizeBooking(ctx.docs[0]));
  });
}

exports.adminSaveShow=callable(async({id,data})=>{
  if(!data || typeof data!=='object' || Array.isArray(data))M.fail('Spettacolo non valido');
  // Only known presentation/configuration fields are public.
  const fields=['titolo','data','eventoSpeciale','prezzoBase','riduzioniAttive','prezzoRidotto','tariffeRidotte','integrazioneRidotti','modalitaCassa','prenotazioniChiuse','prenotazioniChiuseAt','onlineBookingLimit','attivo','seatMapKey','slug','regista','attori','descrizione','locandina','locandinaUrl','imageUrl','luogo','vipSeats','whatsappNumber','telefonoWhatsapp','whatsapp','phone','telefono','prezzo','price','ticketPrice'];
  const patch=Object.fromEntries(Object.entries(data).filter(([key])=>fields.includes(key)));
  for(const [key,max] of [['descrizione',12000],['regista',500],['attori',3000]]) {
    if(patch[key]!==undefined){if(typeof patch[key]!=='string' || patch[key].length>max)M.fail('Dettagli spettacolo non validi');patch[key]=patch[key].trim();}
  }
  if(patch.locandinaUrl!==undefined&&(typeof patch.locandinaUrl!=='string'||patch.locandinaUrl.length>650000||patch.locandinaUrl&&!/^(https:\/\/|data:image\/jpeg;base64,)/.test(patch.locandinaUrl)))M.fail('Locandina non valida');
  if(patch.eventoSpeciale!==undefined&&typeof patch.eventoSpeciale!=='boolean')M.fail('Categoria non valida');
  if(patch.modalitaCassa!==undefined&&!['libera','conferma','solo-online','solo-cassa'].includes(patch.modalitaCassa))M.fail('Modalità di prenotazione non valida.');
  if(patch.attivo!==undefined&&typeof patch.attivo!=='boolean')M.fail('Visibilità non valida');
  if(patch.data!==undefined){const date=new Date(patch.data);if(!Number.isFinite(+date))M.fail('Data non valida');patch.data=Timestamp.fromDate(date);}
  if(patch.prenotazioniChiuseAt)patch.prenotazioniChiuseAt=FieldValue.serverTimestamp();
  if(patch.onlineBookingLimit!==undefined)patch.onlineBookingLimit=M.limit(patch.onlineBookingLimit);
  return store.mutate(id,[],async(ctx,tx)=>{
    if(!ctx.showExists)patch.seatMapKey=M.officialLayoutId;
    if(patch.seatMapKey!==undefined&&patch.seatMapKey!==M.officialLayoutId)M.fail('Piantina non valida');
    const next={...ctx.show,...patch};
    validateTariffs(next);
    if(typeof next.titolo!=='string' || !next.titolo.trim() || next.titolo.length>300 || !Number.isFinite(M.millis(next.data)) || !Number.isInteger(next.prezzoBase) || next.prezzoBase<=0)M.fail('Titolo, data o prezzo non validi');
    if(Object.keys(ctx.claims).length&&M.layoutId(next)!==M.layoutId(ctx.show))M.fail('La piantina si può aggiornare quando la data non ha prenotazioni, posti bloccati o pagamenti in corso.');
    M.assertLayoutCompatible(next,ctx.claims);
    if(Object.values(ctx.claims).some(claim=>claim.subscriber) && series(next)!==series(ctx.show))M.fail('Libera prima i posti dalla sezione Abbonati per cambiare titolo o stagione.');
    ctx.updateShow(patch);
    // Keep the Firestore event small even when old and new posters are both inline.
    ctx.set(ref('calendarRevisions',id),{changedAt:FieldValue.serverTimestamp()});
    if(!ctx.showExists && data.reserveSubscribers===true)await subscribers.seedSingle(tx,ctx,id);
    return {id};
  },{allowCreate:true});
},true);
exports.adminGetSiteSettings=callable(async()=>{
  const [poster, recipientSettings] = await Promise.all([settings.posterRef(db).get(),settings.recipients(db)]);
  return {poster:poster.data()?.poster || '', ...recipientSettings};
},true);

exports.adminSaveSiteSettings=callable(async input=>{
  const {poster,companyEmail,boxOfficeEmail}=settings.validateSettings(input);
  const batch=db.batch();
  batch.set(settings.posterRef(db),{poster});
  batch.set(settings.recipientRef(db),{companyEmail,boxOfficeEmail});
  await batch.commit();
  return {ok:true};
},true);

exports.adminSetSeatBlocked=callable(({showId,seat,blocked,seatMapKey})=>{
  if(typeof blocked!=='boolean'||typeof seat!=='string')M.fail('Dati del posto non validi');
  return store.mutate(showId,[],ctx=>{
    M.assertCurrentLayout(ctx.show,seatMapKey);
    M.seatsForShow(ctx.show,[seat]);
    const current=ctx.claims[seat];
    if(current&&current.type!=='blocked')M.fail('Il posto risulta già prenotato o in acquisto');
    if(blocked&&!current) M.assign(ctx.claims,[seat],{type:'blocked',id:seat});
    if(!blocked&&current) M.release(ctx.claims,'blocked',seat);
    return {ok:true};
  });
},true);

exports.adminDeleteShow=callable(async({id})=>store.mutate(id,[],ctx=>{
  if(Object.keys(ctx.claims).length)M.fail('Ci sono prenotazioni o pagamenti in corso. Nascondi lo spettacolo se non vuoi mostrarlo.');
  ctx.set(ref('calendarRevisions',id),{changedAt:FieldValue.serverTimestamp()});
  ctx.delete(ref('spettacoli',id));ctx.delete(ref('seatState',id));ctx.delete(ref('showAvailability',id));ctx.delete(officeShow(db,id));return {id,deleted:true};
}),true);
exports.adminAddBooking=callable(async({id,data})=>{
  const bookingRef=ref('prenotazioni',id);
  if(!data?.showId)M.fail('Spettacolo richiesto');
  if(data.subscriberId||data.source==='subscription')M.fail('Usa la sezione Abbonati.');
  const email=(data.email ?? '').trim();
  if(email && (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))M.fail('Email spettatore non valida');
  const shouldSend=await store.mutate(data.showId,[bookingRef],ctx=>{
    if(ctx.docs[0])return ctx.docs[0].source==='admin_manual' && !!ctx.docs[0].email;
    M.assertCurrentLayout(ctx.show,data.seatMapKey);
    const normalized=M.normalizeBooking(data);
    const online=normalized.status==='paid'&&!data.accredito;
    const paymentMethod=online?'online':'cash';
    const {ticketChoices,expectedReducedTopUpCents,...details}=data;
    const choices=normalizeChoices(normalized.seats,ticketChoices);
    const pricing=priceSeats(ctx.show,normalized.seats,choices,paymentMethod,{credit:Boolean(data.accredito),expectedTopUp:expectedReducedTopUpCents});
    putBooking(ctx,bookingRef,{...details,...pricing,email,seatMapKey:M.layoutId(ctx.show),source:'admin_manual',paymentMethod,pagato:normalized.status!=='manual_unpaid',
      showTitle:ctx.show.titolo,showDateTime:ctx.show.data,createdAt:FieldValue.serverTimestamp()});
    if(email)ctx.set(ref('emailJobs',id),{customerSent:false,notifyAdmin:false,pending:true,attempts:0});
    return !!email;
  });
  if(shouldSend)await deliverEmail(db,id);
  return {id};
},true,emailOptions);
exports.adminSetTicketCollected=callable(({id,seat,collected})=>{
 if(typeof collected!=='boolean')M.fail('Stato ritiro non valido');
 return withBooking(id,(ctx,bookingRef,booking)=>{
  if(!M.isAuditorium(ctx.show))M.fail('Il ritiro biglietti è disponibile solo per l’Auditorium.');
  if(!booking.seats.includes(String(seat)))M.fail('Posto non presente');
  ctx.set(bookingRef,{...booking,ticketCollectedSeats:{...(booking.ticketCollectedSeats||{}),[String(seat)]:collected}});return {ok:true};
 },{allowSubscriber:true});
},true);
exports.adminSetReductionVerified=callable(({id,seat,verified})=>{
  if(typeof verified!=='boolean'||typeof seat!=='string')M.fail('Esito della verifica non valido.');
  return withBooking(id,(ctx,bookingRef,booking)=>{
    const price=booking.seatPrices?.[seat];
    if(!booking.seats.includes(seat)||!isReduced(price?.category)||booking.accredito)
      M.fail('Il posto non ha un biglietto ridotto da verificare.');
    if(Boolean(price.reductionVerified)===verified)return {verified};
    ctx.set(bookingRef,{...booking,seatPrices:{...booking.seatPrices,[seat]:{...price,reductionVerified:verified}}});
    return {verified};
  });
},true);
exports.adminDeleteBooking=callable(({id})=>withBooking(id,(ctx,bookingRef)=>{
  M.release(ctx.claims,'booking',id);ctx.delete(bookingRef);return {ok:true};
}),true);
exports.adminRemoveSeat=callable(({id,seat})=>withBooking(id,(ctx,bookingRef,booking)=>{
  if(!booking.seats.includes(seat))M.fail('Posto non presente');
  const remaining=booking.seats.filter(s=>s!==seat);
  if(!remaining.length){M.release(ctx.claims,'booking',id);ctx.delete(bookingRef);}
  else putBooking(ctx,bookingRef,{...booking,seats:remaining,...priceSubset(booking,remaining)});
  return {ok:true};
}),true);
function changeSeatPayment(ctx,bookingRef,booking,seat,nextStatus,accredito,splitRef,ticketCollected) {
  const retainCollection = typeof ticketCollected === 'boolean';
  if (!booking.seats.includes(seat)) M.fail('Posto non presente');
  if (booking.status === nextStatus && Boolean(booking.accredito) === accredito) return {ok:true};

  const remaining = booking.seats.filter(s => s !== seat);
  const remainingPrice = priceSubset(booking, remaining);
  const unit = (booking.amountTotal || 0) - remainingPrice.amountTotal;
  const captured = booking.seatPrices?.[seat];
  const online = nextStatus === 'paid';
  const paymentMethod = online ? 'online' : 'cash';
  const wasOnline = booking.status === 'paid';
  const originalUnitPriceCents = captured?.baseCents || booking.originalUnitPriceCents
    || (wasOnline && unit > 0 ? unit : ctx.show.prezzoBase);
  const pricing = ticketPrice(originalUnitPriceCents, 1, paymentMethod);
  if (accredito) pricing.amountTotal=0;
  else if (!booking.accredito && wasOnline === online) pricing.amountTotal=unit;
  if (captured) {
    const price={...captured, amountCents:pricing.amountTotal};
    if (accredito) delete price.reductionVerified;
    pricing.seatPrices={[seat]:price};
  }
  const collected = {...booking.ticketCollectedSeats};
  delete collected[seat];

  const updated = {
    ...booking,
    ...pricing,
    seats: [seat],
    status: nextStatus,
    accredito,
    pagato: online || nextStatus === 'manual_paid',
    paymentMethod,
    metodoPagamento: accredito ? 'Accredito' : online ? 'Online' : 'Cassa',
    ticketCollectedSeats: retainCollection ? {[seat]:ticketCollected} : (booking.ticketCollectedSeats?.[seat] ? {[seat]:true} : {}),
  };

  if (booking.seats.length === 1) {
    putBooking(ctx, bookingRef, updated);
  } else {
    putBooking(ctx, bookingRef, {
      ...booking,
      seats: remaining,
      ...remainingPrice,
      ticketCollectedSeats: collected,
    });
    putBooking(ctx, splitRef, {...updated, source:'admin_split_payment_status'});
  }
  return {ok:true};
}

exports.adminSetSeatPayment=callable(({id,seat,status})=>{
  const accredito = status === 'credit';
  if (!accredito && !M.statuses.has(status)) M.fail('Stato non valido');
  const nextStatus = accredito ? 'manual_unpaid' : status;
  const splitRef = db.collection('prenotazioni').doc();
  return withBooking(id,(ctx,bookingRef,booking)=>changeSeatPayment(ctx,bookingRef,booking,seat,nextStatus,accredito,splitRef));
},true);

exports.adminSetBoxOfficeAccess=callable(async({email,allowed})=>{
  if(typeof email!=='string' || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || typeof allowed!=='boolean')M.fail('Indirizzo email non valido.');
  const user=await getAuth().getUserByEmail(email.trim()).catch(error=>{
    if(error.code==='auth/user-not-found')M.fail('Crea prima l’utente in Firebase Authentication.');
    throw error;
  });
  const member=officeMember(db,user.uid);
  if(allowed) {
    if(user.disabled)M.fail('Questo account è disabilitato.');
    await member.set({grantedAt:FieldValue.serverTimestamp()});
  } else {
    await member.delete();
  }
  return {allowed};
},true);

function boxOffice(handler,options={}) {
  return onCall(options,async request=>{
    if(!request.auth)throw new HttpsError('unauthenticated','Accedi al botteghino.');
    try {
      return await handler(request.data || {},request.auth);
    } catch(error) {
      if(error instanceof HttpsError)throw error;
      throw new HttpsError('failed-precondition',error.message || 'Operazione non disponibile.');
    }
  });
}

async function requireBoxOffice(tx,auth) {
  if(auth.token.admin===true)return;
  if(!(await tx.get(officeMember(db,auth.uid))).exists)
    throw new HttpsError('permission-denied','Accesso al botteghino richiesto.');
}

exports.boxOfficeOpenShow=boxOffice(({showId},auth)=>db.runTransaction(async tx=>{
  await requireBoxOffice(tx,auth);
  const board=officeShow(db,M.id(showId));
  const [event,ready]=await tx.getAll(ref('spettacoli',showId),board);
  if(!event.exists)M.fail('Spettacolo non disponibile.');
  M.assertCurrentLayout(event.data(),M.officialLayoutId);
  if(!ready.exists) {
    const room=await store.prepare(tx,showId,[]);
    const bookings=await tx.get(db.collection('prenotazioni').where('showId','==',showId));
    for(const entry of bookings.docs)tx.set(board.collection('spectators').doc(entry.id),spectatorRecord(entry.data()));
    tx.set(board,{ready:true});
    room.commit();
  }
  return {ready:true};
}));


exports.boxOfficeCreateBooking=boxOffice(async({showId,requestId,seatMapKey,...input},auth)=>{
  const id='diana_new_'+crypto.createHash('sha256').update(auth.uid+':'+M.id(requestId)).digest('hex');
  const bookingRef=ref('prenotazioni',id);
  const result=await db.runTransaction(async tx=>{
    await requireBoxOffice(tx,auth);
    const details=officeBooking(input);
    const fingerprint=crypto.createHash('sha256').update(JSON.stringify([showId,seatMapKey,details])).digest('hex');
    const room=await store.prepare(tx,showId,[bookingRef]);
    const ctx=room.context;
    const existing=ctx.docs[0];
    if(existing){
      if(existing.boxOfficeRequest!==fingerprint)M.fail('La richiesta è già stata usata per un’altra prenotazione.');
      return {id,email:!!details.email};
    }
    const {seats,choices,expectedTotalCents,expectedReducedTopUpCents,firstName,lastName,phone,email,paid,collected}=details;
    M.assertCurrentLayout(ctx.show,seatMapKey);
    const pricing=priceSeats(ctx.show,seats,choices,'cash',{expectedTopUp:expectedReducedTopUpCents});
    if(pricing.amountTotal!==expectedTotalCents)M.fail('Il prezzo è cambiato. Controlla il totale e riprova.');
    putBooking(ctx,bookingRef,{
      ...pricing,showId,seats,seatMapKey:M.layoutId(ctx.show),firstName,lastName,phone,email,
      nome:firstName,cognome:lastName,telefono:phone,showTitle:ctx.show.titolo,showDateTime:ctx.show.data,
      spettacolo:ctx.show.titolo,source:'boxoffice_manual',prenotatoDa:'Botteghino Diana',
      registeredByUid:auth.uid,boxOfficeRequest:fingerprint,createdAt:FieldValue.serverTimestamp(),
      status:paid?'manual_paid':'manual_unpaid',pagato:paid,paymentMethod:'cash',metodoPagamento:'Cassa',
      ticketCollectedSeats:collected?Object.fromEntries(seats.map(seat=>[seat,true])):{},
    });
    if(email)ctx.set(ref('emailJobs',id),{customerSent:false,notifyAdmin:false,pending:true,attempts:0});
    room.commit();
    return {id,email:!!email};
  });
  if(result.email)await deliverEmail(db,id).catch(()=>console.warn('Conferma del botteghino in coda.'));
  return {id};
},emailOptions);

exports.boxOfficeConfirm=boxOffice(({showId,id,seat,action},auth)=>{
  if(typeof seat!=='string' || !['pay','unpay','collect','uncollect','both'].includes(action))M.fail('Azione non valida.');
  const original=ref('prenotazioni',id);
  const splitId=crypto.createHash('sha256').update(id+':'+seat).digest('hex');
  const splitRef=ref('prenotazioni','diana_'+splitId);
  return db.runTransaction(async tx=>{
    await requireBoxOffice(tx,auth);
    const room=await store.prepare(tx,showId,[original,splitRef]);
    const ctx=room.context;
    M.assertCurrentLayout(ctx.show,M.officialLayoutId);
    M.seatsForShow(ctx.show,[seat]);
    const match=ctx.claims[seat];
    const currentRef=match?.type==='booking' &&
      (match.id===original.id ? original : match.id===splitRef.id ? splitRef : null);
    const row=currentRef===original ? ctx.docs[0] : ctx.docs[1];
    if(!currentRef || row?.showId!==showId || !M.normalizeBooking(row).seats.includes(seat))
      M.fail('La prenotazione è cambiata. Seleziona di nuovo il posto.');
    const booking=M.normalizeBooking(row);
    const alreadyCollected=booking.ticketCollectedSeats?.[seat]===true;
    const collected=action==='both'||action==='collect'?true:action==='uncollect'?false:alreadyCollected;
    const cash=!booking.accredito&&!booking.subscriberId&&booking.status!=='paid';
    const paymentStatus=action==='unpay'?'manual_unpaid':['pay','both'].includes(action)?'manual_paid':null;
    if(action==='unpay'&&!cash)M.fail('Puoi annullare solo un pagamento registrato al botteghino.');
    if(cash&&paymentStatus&&booking.status!==paymentStatus) {
      changeSeatPayment(ctx,currentRef,booking,seat,paymentStatus,false,splitRef,collected);
    } else if(collected!==alreadyCollected) {
      ctx.set(currentRef,{...booking,ticketCollectedSeats:{...booking.ticketCollectedSeats,[seat]:collected}});
    }
    room.commit();
    return {ok:true};
  });
});

function cancellationUrl(lock){const url=new URL(process.env.CHECKOUT_CANCEL_URL);url.searchParams.set('checkout_cancel',lock.id);if(lock.venueId)url.searchParams.set('teatro',lock.venueId);return url.toString();}
function sessionParams(lock) {
  const groups=lock.seatPrices ? ticketGroups(lock.seatPrices)
    : [{amountCents:lock.amountTotal/lock.seats.length,seats:lock.seats}];
  const lineItems=groups.map(({label,amountCents,seats})=>({
    price_data:{currency:'eur',unit_amount:amountCents,product_data:{
      name:label ? lock.showTitle.slice(0,180) + ' · ' + label : lock.showTitle,
      description:'Posti: ' + (label && seats.length>50 ? seats.slice(0,50).join(', ') + '…' : seats.join(', ')),
    }},
    quantity:seats.length,
  }));
  return {mode:'payment',payment_method_types:['card'],customer_email:lock.customer.email,
    expires_at:Math.floor(M.millis(lock.expiresAt)/1000),
    line_items:lineItems,
    metadata:{lockId:lock.id,showId:lock.showId,backend:'optimized-v1'},
    success_url:process.env.CHECKOUT_SUCCESS_URL,cancel_url:cancellationUrl(lock)};
}
function publicPrice(show,seats,choices,method,input) {
  const pricing=priceSeats(show,seats,choices,method,{expectedTopUp:input.expectedReducedTopUpCents});
  if(input.expectedTotalCents!==undefined && input.expectedTotalCents!==pricing.amountTotal)
    M.fail('Le tariffe sono cambiate. Verifica il totale e riprova.');
  return pricing;
}
exports.createCheckoutSession=callable(async input=>{
  const stripe=getStripe();
  for(const key of ['CHECKOUT_SUCCESS_URL','CHECKOUT_CANCEL_URL'])if(!/^https?:\/\//.test(process.env[key] || ''))M.fail('URL pagamento non configurati');
  const showId=M.id(input.showId),requested=M.seats(input.seats),customer=M.validateCustomer(input.customer);
  const requestId=input.requestId || crypto.randomUUID();
  if(!/^[a-f0-9-]{36}$/i.test(requestId))M.fail('Richiesta non valida');
  const choices=normalizeChoices(requested,input.ticketChoices);
  checkBookingRate(customer,requestId,showId);
  const lockRef=ref('blocchiPosti',requestId),fingerprint=M.fingerprint(showId,requested,customer,choices);
  const expiresAt=Timestamp.fromMillis(Date.now()+60*60000),createdAt=Timestamp.now();
  const hold=await store.mutate(showId,[lockRef],ctx=>{
    // Re-check the current payment mode even on retries of a pending session.
    if(ctx.show.modalitaCassa==='solo-cassa')M.fail('Per questo spettacolo si paga solo in cassa. Ricarica la pagina per prenotare.');
    const old=ctx.docs[0];
    if(old){
      if(old.fingerprint!==fingerprint)M.fail('Richiesta già usata con dati diversi');
      if(old.status!=='pending' || Date.now()>=deadline(old))M.fail('Tentativo terminato. Ricarica la pagina.');
      if(input.expectedTotalCents!==undefined && input.expectedTotalCents!==old.amountTotal)
        M.fail('Per questi posti è già in corso un pagamento con un importo diverso. Riprova dopo lo sblocco.');
      const topUp=Math.max(0,...Object.values(old.seatPrices || {}).map(price=>price.topUpCents || 0));
      if(input.expectedReducedTopUpCents!==undefined && input.expectedReducedTopUpCents!==topUp)
        M.fail('È già in corso un pagamento con condizioni diverse. Riprova dopo lo sblocco.');
      return {...old,id:requestId};
    }
    M.assertCurrentLayout(ctx.show,input.seatMapKey);
    M.checkoutAllowed(ctx.show,ctx.claims,requested);
    M.assign(ctx.claims,requested,{type:'lock',id:requestId});
    const lock={showId,seatMapKey:M.layoutId(ctx.show),seats:requested,customer,fingerprint,status:'pending',expiresAt,createdAt,releaseAfter:Timestamp.fromMillis(Date.now()+HOLD_MS),stripeLivemode:/^[sr]k_live_/.test(process.env.STRIPE_SECRET_KEY||''),
      ...publicPrice(ctx.show,requested,choices,'online',input),showTitle:ctx.show.titolo,showDateTime:new Date(M.millis(ctx.show.data)).toISOString()};
    ctx.set(lockRef,lock);return {...lock,id:requestId};
  });
  // A failed HTTP response does NOT mean Stripe failed to create the session.
  // Leave ambiguous holds for a signed expiration event or verified reconciliation.
  if(Date.now()>=deadline(hold))M.fail('Tempo per il pagamento terminato. Ricarica la pagina.');
  const session=hold.sessionId?await stripe.checkout.sessions.retrieve(hold.sessionId):await stripe.checkout.sessions.create(sessionParams(hold),{idempotencyKey:`artenauta-${requestId}`});
  await lockRef.update({sessionId:session.id});
  if(session.status!=='open' || !session.url)M.fail('Sessione non più disponibile. Ricarica la pagina.');
  return {url:session.url};
},false,stripeOptions);

exports.createCashReservation=callable(async input=>{
  const showId=M.id(input.showId),requested=M.seats(input.seats),customer=M.validateCustomer(input.customer);
  const requestId=input.requestId;
  if(!/^[a-f0-9-]{36}$/i.test(requestId || ''))M.fail('Richiesta non valida');
  checkBookingRate(customer,requestId,showId);
  const bookingId=`cash_${requestId}`,bookingRef=ref('prenotazioni',bookingId),requestRef=ref('cashRequests',requestId);
  const choices=normalizeChoices(requested,input.ticketChoices);
  const fingerprint=M.fingerprint(showId,requested,customer,choices);
  await store.mutate(showId,[requestRef,bookingRef],ctx=>{
    const receipt=ctx.docs[0];
    if(receipt){
      if(receipt.fingerprint!==fingerprint)M.fail('Richiesta già usata con dati diversi');
      if(!ctx.docs[1])M.fail('Prenotazione annullata. Contatta il teatro.');
      return; // Retrying an already saved request never creates a second booking.
    }
    M.assertCurrentLayout(ctx.show,input.seatMapKey);
    M.reservationAllowed(ctx.show);
    if(ctx.show.modalitaCassa==='solo-online')M.fail('Per questo spettacolo è richiesto il pagamento online.');
    const remaining=M.availability(showId,ctx.show,ctx.claims).onlineBookingRemaining;
    const beyondOnlineLimit=ctx.show.modalitaCassa!=='solo-cassa' && remaining!==null && requested.length>remaining;
    // assign() inside putBooking rejects occupied seats and active Stripe holds.
    putBooking(ctx,bookingRef,{
      ...customer,showId,seatMapKey:M.layoutId(ctx.show),showTitle:ctx.show.titolo,
      showDateTime:new Date(M.millis(ctx.show.data)).toISOString(),seats:requested,
      status:'manual_unpaid',pagato:false,paymentMethod:'cash',metodoPagamento:'Cassa',
      source:'public_cash',beyondOnlineLimit,...publicPrice(ctx.show,requested,choices,'cash',input),
      cancellationNotice:'Puoi disdire fino a '+cancellationNoticeHours+' ore prima dello spettacolo.',
      createdAt:FieldValue.serverTimestamp(),
    });
    ctx.set(requestRef,{bookingId,showId,fingerprint,createdAt:FieldValue.serverTimestamp()});
    ctx.set(ref('emailJobs',bookingId),{customerSent:false,notifyAdmin:true,companySent:false,boxOfficeSent:false,pending:true,attempts:0});
  });
  await deliverEmail(db,bookingId);
  const email=await ref('emailJobs',bookingId).get();
  return {bookingId,status:'confirmed',paymentMethod:'cash',emailStatus:email.data()?.customerSent?'sent':'pending'};
},false,emailOptions);

// The random, unguessable booking reference acts as a receipt token. Never expose customer PII.
exports.getCashReservationStatus=callable(async({bookingId})=>{
  if(!/^cash_[a-f0-9-]{36}$/i.test(bookingId || ''))M.fail('Riferimento non valido');
  const snap=await ref('prenotazioni',bookingId).get();
  if(!snap.exists)return {status:'not_found'};
  const b=snap.data();
  if(b.source!=='public_cash')M.fail('Riferimento non valido');
  const job=await ref('emailJobs',bookingId).get();
  return {status:'confirmed',paymentMethod:'cash',showTitle:b.showTitle,showDateTime:b.showDateTime,
    seats:b.seats,amountTotal:b.amountTotal,ticketGroups:ticketGroups(b.seatPrices),emailStatus:job.data()?.customerSent?'sent':'pending'};
});

async function applySession(session) {
  const lockId=session.metadata?.lockId,showId=session.metadata?.showId;
  if(!lockId || !showId)return;
  const lockRef=ref('blocchiPosti',lockId),bookingRef=ref('prenotazioni',session.id);
  const paid=session.status==='complete' && session.payment_status==='paid';
  const expired=session.status==='expired';
  if(!paid && !expired)return;
  await store.mutate(showId,[lockRef,bookingRef],ctx=>{
    const lock=ctx.docs[0];
    if(lock?.sessionId && lock.sessionId!==session.id)M.fail('Sessione incompatibile');
    if(ctx.docs[1])return; // Idempotent even for retries after admin edits.
    if(!lock){
      if(!expired)M.fail('Blocco mancante: riconciliare il pagamento precedente alla migrazione');
      M.release(ctx.claims,'lock',lockId);ctx.set(lockRef,{showId,status:'expired',sessionId:session.id,releaseReason:'verified_stripe_expiration'});return;
    }
    if(lock.status==='completed')return; // Booking may have been removed by an admin.
    if(expired){if(lock.status==='expired')return;M.release(ctx.claims,'lock',lockId);ctx.set(lockRef,{status:'expired',sessionId:session.id},{merge:true});return;}
    if(lock.status==='expired')M.fail('Pagamento su blocco già scaduto: verificare Stripe');
    if(session.currency!=='eur' || !Number.isInteger(session.amount_total) || session.amount_total<=0 || (lock.amountTotal!=null && session.amount_total!==lock.amountTotal))M.fail('Importo o valuta non validi');
    M.release(ctx.claims,'lock',lockId);
    const booking={...(lock.customer || {}),showId,seatMapKey:M.layoutId(ctx.show),showTitle:lock.showTitle || ctx.show.titolo,
      showDateTime:lock.showDateTime || new Date(M.millis(ctx.show.data)).toISOString(),seats:lock.seats,
      ...(Number.isSafeInteger(lock.originalUnitPriceCents) && Number.isSafeInteger(lock.onlineFeePerSeatCents) ? {originalUnitPriceCents:lock.originalUnitPriceCents,onlineFeePerSeatCents:lock.onlineFeePerSeatCents} : {}),
      ...(lock.seatPrices ? {seatPrices:lock.seatPrices} : {}),
      status:'paid',pagato:true,paymentMethod:'online',stripeSessionId:session.id,amountTotal:session.amount_total,
      createdAt:FieldValue.serverTimestamp(),paidAt:FieldValue.serverTimestamp(),source:'stripe'};
    putBooking(ctx,bookingRef,booking);
    ctx.set(lockRef,{status:'completed',sessionId:session.id},{merge:true});
    ctx.set(ref('emailJobs',session.id),{customerSent:false,notifyAdmin:true,companySent:false,boxOfficeSent:false,pending:true,attempts:0});
  });
  if(paid)await deliverEmail(db,session.id);
}
exports.stripeWebhook=onRequest({invoker:'public',secrets:[...checkoutEmailOptions.secrets,"STRIPE_WEBHOOK_SECRET"]},async(req,res)=>{
  if(req.method!=='POST')return res.status(405).send('Method not allowed');
  let event;
  try{event=getStripe().webhooks.constructEvent(req.rawBody,req.headers['stripe-signature'],process.env.STRIPE_WEBHOOK_SECRET);}
  catch{return res.status(400).send('Firma webhook non valida');}
  try{
    if(['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded'].includes(event.type))await applySession(event.data.object);
    return res.json({received:true});
  }catch(error){console.error('Webhook da ritentare',event.id,error.code);return res.status(500).send('Retry required');}
});
// Backward-compatible endpoint: 1 document read, ZERO writes or scans.
exports.getShowAvailability=callable(async({showId})=>{
  const snap=await ref('showAvailability',showId).get();return snap.exists?snap.data():{reservedSeats:[],lockedSeats:[]};
});
exports.getCheckoutStatus=callable(async({sessionId})=>{
  if(!/^cs_(test_|live_)?[A-Za-z0-9]{10,200}$/.test(sessionId || ''))M.fail('Riferimento non valido');
  const snap=await ref('prenotazioni',sessionId).get();return {status:snap.exists?'confirmed':'pending'};
});

const lifecycle=makeLifecycle({db,store,M,getStripe,applySession,FieldPath});
exports.cancelCheckout=callable(async({lockId})=>{
  if(!/^[a-f0-9-]{36}$/i.test(lockId||''))M.fail('Riferimento non valido');
  return lifecycle.reconcile(await ref('blocchiPosti',lockId).get(),{cancel:true});
},false,checkoutEmailOptions);
exports.reconcileCheckouts=callable(async({showId,afterId})=>{
  M.id(showId);const unresolved=[];
  let query=db.collection('blocchiPosti').where('showId','==',showId).where('status','==','pending').orderBy(FieldPath.documentId());
  if(afterId)query=query.startAfter(M.id(afterId));
  const snapshots=await query.limit(5).get();
  for(const doc of snapshots.docs){try{if((await lifecycle.reconcile(doc)).status==='pending')unresolved.push(doc.id);}catch(error){unresolved.push(doc.id);console.error('checkout_reconciliation_failed',{lockId:doc.id,code:error.code||error.type||'unknown'});}}
  return {checked:snapshots.size,unresolved,nextCursor:snapshots.size===5?snapshots.docs.at(-1).id:null};
},true,checkoutEmailOptions);
async function retryBookingEmails(){
  if(process.env.ENABLE_EMAILS!=="true")return;
  const pending=await db.collection("emailJobs").where("pending","==",true).where("attempts","<",5).limit(15).get();
  await Promise.all(pending.docs.map(job=>deliverEmail(db,job.id)));
}
exports.retryBookingEmail=callable(async({id})=>{await deliverEmail(db,M.id(id));return {ok:true};},true,emailOptions);

// Checkout expiry is reconciled independently of webhook delivery.


// Attendance confirmations are independent of seat reservations and payment.
exports.expireCheckoutHolds=onSchedule({...checkoutEmailOptions,schedule:'every 1 minutes',timeZone:'Europe/Rome',timeoutSeconds:300,retryCount:2,maxInstances:1},()=>lifecycle.sweep());
const {makeAttendance}=require('./attendance.cjs');
const attendance=makeAttendance({enabled:process.env.ENABLE_CASH_ATTENDANCE==='true',db,store,baseUrl:'https://europe-west1-'+(process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'artenauta-teatro-booking')+'.cloudfunctions.net/confirmCashAttendance'});
exports.adminRequestCashAttendance=callable(({id})=>attendance.request(id),true,emailOptions);
exports.adminQueueCashAttendance=callable(({showId,scope})=>attendance.queue(showId,scope),true);
exports.adminListAttendanceRequests=callable(({showId})=>attendance.list(showId),true);
exports.adminRevokeAttendanceRequest=callable(({id})=>attendance.revoke(id),true);
exports.confirmCashAttendance=onRequest({invoker:'public'},require('./attendance-http.cjs').handler(attendance));
exports.dispatchCashAttendance=onSchedule({...emailOptions,schedule:'every 2 minutes',timeZone:'Europe/Rome',timeoutSeconds:150,maxInstances:1},()=>attendance.dispatch());


// Personal booking links: read-only GET and explicit, transactional cancellation.
const {makeManagement}=require('./booking-management.cjs');
exports.manageBooking=onRequest({invoker:'public'},require('./booking-management-http.cjs').handler(makeManagement({db,store})));
exports.bookingEmailLogo=onRequest({invoker:'public'},(req,res)=>{
  if (!['GET','HEAD'].includes(req.method)) return res.set('Allow','GET, HEAD').sendStatus(405);
  res.set('X-Content-Type-Options','nosniff');
  return res.sendFile('booking-email-logo.png',{root:__dirname,maxAge:'1d'});
});
const {onDocumentCreated}=require('firebase-functions/v2/firestore');
const cancellationMailer=require('./cancellation-email.cjs').makeCancellationMailer({db});
exports.notifyBookingCancellation=onDocumentCreated({secrets:['BREVO_API_KEY'],document:'cancellationEmailJobs/{id}',retry:true,maxInstances:1,concurrency:1},event=>cancellationMailer.deliver(event.params.id));


exports.adminSaveSubscriber=callable(data=>subscribers.save(data),true);
exports.adminAssignSubscriber=callable(data=>data.batch!==undefined?subscribers.assignBatch(data):subscribers.assign(data),true);
exports.adminRemoveSubscriber=callable(data=>subscribers.remove(data),true);

const {onDocumentWritten}=require('firebase-functions/v2/firestore');
const calendar=require('./public-calendar.cjs');
function publishCalendar(event){
  return calendar.publish(db,event.params.id);
}
exports.publishShowCalendar=onDocumentWritten({document:'calendarRevisions/{id}',retry:true},publishCalendar);
exports.publishCalendarAvailability=onDocumentWritten({document:'showAvailability/{id}',retry:true},event=>{
  const {before,after}=event.data;
  if(calendar.unavailable(before.data())!==calendar.unavailable(after.data()))return publishCalendar(event);
});

// The original checkout sweep and attendance dispatcher keep their own schedules.
// Use the scheduled slot, not the invocation time, to handle delayed deliveries.
let calendarInitialized=false;
async function ensureCalendar(){
  if(calendarInitialized)return;
  await calendar.publish(db);
  calendarInitialized=true;
}

exports.scheduledMaintenance=onSchedule({
  ...emailOptions,schedule:'*/5 * * * *',timeZone:'Etc/UTC',
  timeoutSeconds:300,retryCount:3,maxInstances:1
},async event=>{
  const tasks=[
    ['editorial',()=>publishScheduled(db,()=>FieldValue.serverTimestamp())],
    ['attendance',()=>attendance.sweep()],
    ['cancellations',()=>cancellationMailer.sweep()],
    ['calendar',ensureCalendar],
  ];
  if(new Date(event.scheduleTime).getUTCMinutes()%10===0)tasks.push(['bookingEmails',retryBookingEmails]);
  const results=await Promise.allSettled(tasks.map(async ([,run])=>run()));
  const failures=tasks.filter((_,index)=>results[index].status==='rejected').map(([name])=>name);
  if(failures.length)throw Error('Scheduled tasks failed: '+failures.join(', '));
});
