const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,Timestamp,FieldValue}=require('firebase-admin/firestore');
const {makeStore}=require('../store.cjs');
const M=require('../model.cjs');
const enabled=Boolean(process.env.FIRESTORE_EMULATOR_HOST);
let db,store,app,rulesEnv;
const projectId='demo-artenauta-booking';
before(async()=>{
  if(!enabled)return;
  app=initializeApp({projectId},'cost-tests');db=getFirestore(app);store=makeStore(db,FieldValue);
  const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
  const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
  rulesEnv=await initializeTestEnvironment({projectId,firestore:{host,port:Number(port),rules:fs.readFileSync(path.join(__dirname,'../../firestore.rules'),'utf8')}});
});
after(async()=>{if(rulesEnv)await rulesEnv.cleanup();if(app)await deleteApp(app);});
const scenario=(name,fn)=>test(name,{skip:!enabled},fn);
async function createShow(extra={}){
  const id=crypto.randomUUID();await db.collection('spettacoli').doc(id).set({titolo:id,data:Timestamp.fromDate(new Date('2099-01-01')),prezzoBase:1200,...extra});return id;
}
scenario('emulator: two real concurrent transactions cannot acquire the same seat',async()=>{
  const showId=await createShow();
  const reserve=lock=>store.mutate(showId,[],ctx=>M.assign(ctx.claims,['A1'],{type:'lock',id:lock}));
  const results=await Promise.allSettled([reserve('one'),reserve('two')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected').length,1);
  assert.equal(Object.keys((await db.collection('seatState').doc(showId).get()).data().claims).length,1);
});
scenario('emulator: concurrent different seats respect the last online ticket limit',async()=>{
  const showId=await createShow({onlineBookingLimit:1});
  const reserve=seat=>store.mutate(showId,[],ctx=>{M.checkoutAllowed(ctx.show,ctx.claims,[seat]);M.assign(ctx.claims,[seat],{type:'lock',id:seat});});
  const results=await Promise.allSettled([reserve('A1'),reserve('A2')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
});
scenario('emulator: bootstraps legacy bookings once, then updates neither cache nor timestamp on no-op',async()=>{
  const showId=await createShow();
  await db.collection('prenotazioni').doc('legacy-'+showId).set({showId,posto:"A1",pagato:true});
  await store.mutate(showId,[],()=>{});
  const before=await db.collection('showAvailability').doc(showId).get();
  assert.deepEqual(before.data().reservedSeats,['A1']);
  await store.mutate(showId,[],()=>{});
  const after=await db.collection('showAvailability').doc(showId).get();
  assert.equal(before.updateTime.toMillis(),after.updateTime.toMillis());
});
scenario('emulator: callback failure rolls back both claims and booking writes',async()=>{
  const showId=await createShow(),bookingRef=db.collection('prenotazioni').doc('fail-'+showId);
  await assert.rejects(store.mutate(showId,[],ctx=>{
    M.assign(ctx.claims,['A1'],{type:'booking',id:bookingRef.id,online:false});
    ctx.set(bookingRef,{showId,seats:['A1']});throw new Error('Interrupted');
  }),/Interrupted/);
  assert.equal((await bookingRef.get()).exists,false);
  assert.equal((await db.collection('seatState').doc(showId).get()).exists,false);
});
scenario('emulator: ambiguous historical bookings fail closed',async()=>{
  const showId=await createShow();await db.collection('prenotazioni').doc('ambiguous-'+showId).set({showTitle:showId,seats:['A1'],status:'manual_unpaid'});
  await assert.rejects(store.mutate(showId,[],()=>{}),/senza showId/);
});
scenario('rules: public can read availability but cannot access private data or mutate seats',async()=>{
  const {assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
  const {doc,getDoc,setDoc}=require('firebase/firestore');
  const showId=await createShow();await store.mutate(showId,[],()=>{});
  const publicDb=rulesEnv.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(publicDb,'showAvailability',showId)));
  await assertFails(getDoc(doc(publicDb,'seatState',showId)));
  await assertFails(getDoc(doc(publicDb,'prenotazioni','anything')));
  await assertFails(getDoc(doc(publicDb,'blocchiPosti','anything')));
  await assertFails(setDoc(doc(publicDb,'showAvailability',showId),{reservedSeats:[]}));
});
scenario('rules: admin claims allow private reads but even admins must use transactional backend writes',async()=>{
  const {assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
  const {doc,getDoc,setDoc}=require('firebase/firestore');
  const adminDb=rulesEnv.authenticatedContext('admin',{admin:true}).firestore();
  const otherDb=rulesEnv.authenticatedContext('other',{admin:false}).firestore();
  await assertSucceeds(getDoc(doc(adminDb,'prenotazioni','anything')));
  await assertFails(getDoc(doc(otherDb,'prenotazioni','anything')));
  await assertFails(setDoc(doc(adminDb,'prenotazioni','anything'),{seats:['A1']}));
});


scenario('rules: staff can stream only the limited spectator view and revocation removes access',async()=>{
  const {assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
  const {collection,doc,getDoc,getDocs,setDoc}=require('firebase/firestore');
  const uid='fixture-cashier';
  const showId='fixture-office';
  const member=db.collection('boxOfficeStaff').doc(uid);
  await member.set({active:true});
  await db.collection('boxOfficeShows').doc(showId).collection('spectators').doc('reservation').set({firstName:'Anna'});
  const staff=rulesEnv.authenticatedContext(uid).firestore();
  const visitor=rulesEnv.unauthenticatedContext().firestore();
  const other=rulesEnv.authenticatedContext('other-cashier').firestore();
  const view=client=>collection(client,'boxOfficeShows',showId,'spectators');

  await assertSucceeds(getDoc(doc(staff,'boxOfficeStaff',uid)));
  await assertSucceeds(getDocs(view(staff)));
  await assertFails(getDocs(view(visitor)));
  await assertFails(getDocs(view(other)));
  await assertFails(getDoc(doc(staff,'prenotazioni','reservation')));
  await assertFails(setDoc(doc(staff,'boxOfficeStaff','other-cashier'),{active:true}));
  await assertFails(setDoc(doc(view(staff),'reservation'),{status:'manual_paid'}));
  await member.delete();
  await assertFails(getDocs(view(staff)));
});

scenario('calendar: public reads only, attendance lists limited to admins',async()=>{
  const {assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
  const {collection,getDocs,doc,getDoc,setDoc}=require('firebase/firestore');
  const visitor=rulesEnv.unauthenticatedContext().firestore();
  const admin=rulesEnv.authenticatedContext('theatre-admin',{admin:true}).firestore();
  await assertSucceeds(getDoc(doc(visitor,'sitePublic','calendar')));
  await assertFails(setDoc(doc(admin,'sitePublic','calendar'),{payload:'[]'}));
  await assertFails(getDocs(collection(visitor,'attendanceRequests')));
  await assertSucceeds(getDocs(collection(admin,'attendanceRequests')));
});
scenario('calendar: initial sync, price updates, no redundant writes, limits and withdrawals',async()=>{
  const {publish}=require('../public-calendar.cjs');
  const id=await createShow({locandinaUrl:'private-test',noteInterne:'secret',tariffeRidotte:[{label:'Studenti',priceCents:900}]});
  const calendar=db.doc('sitePublic/calendar');
  const find=async()=>JSON.parse((await calendar.get()).data().payload).find(row=>row.id===id);
  await publish(db);
  const original=await find();
  assert.equal(original.tariffeRidotte[0].priceCents,900);
  assert.equal(original.noteInterne,undefined);
  assert.equal(original.locandinaUrl,undefined);
  const first=(await calendar.get()).updateTime;
  await publish(db,id);
  assert.ok(first.isEqual((await calendar.get()).updateTime));
  await db.doc('spettacoli/'+id).update({prezzoBase:1800});
  await db.doc('showAvailability/'+id).set({onlineBookingRemaining:0});
  await publish(db,id);
  const changed=await find();
  assert.equal(changed.prezzoBase,1800);
  assert.equal(changed.limitReached,true);
  assert.notEqual(changed.version,original.version);
  await db.doc('spettacoli/'+id).update({attivo:false});
  await publish(db,id);
  assert.equal(await find(),undefined);
  await db.doc('spettacoli/'+id).delete();
  await publish(db,id);
  assert.equal(await find(),undefined);
});

scenario('rules: editors can manage a draft but never read spectator data',async()=>{
  const {assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
  const {doc,getDoc,setDoc,serverTimestamp}=require('firebase/firestore');
  const visitor=rulesEnv.unauthenticatedContext().firestore();
  const editor=rulesEnv.authenticatedContext('writer',{siteEditor:true}).firestore();
  const draft=client=>doc(client,'editoriale','draft');
  const page={payload:'{}',revision:1,updatedAt:serverTimestamp()};
  await assertSucceeds(setDoc(draft(editor),page));
  await assertSucceeds(getDoc(draft(editor)));
  await assertFails(getDoc(draft(visitor)));
  await assertFails(setDoc(draft(visitor),page));
  await assertFails(getDoc(doc(editor,'prenotazioni','fixture')));
  await assertFails(getDoc(doc(editor,'subscribers','fixture')));
  await assertFails(getDoc(doc(editor,'bookingCancellations','fixture')));
  await assertSucceeds(getDoc(doc(visitor,'editoriale','public')));
});

scenario('rules: pagine private fino alla pubblicazione, immutabili e protette dalle vecchie redazioni',async()=>{
  const {assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
  const {doc,getDoc,setDoc,serverTimestamp}=require('firebase/firestore');
  const visitor=rulesEnv.unauthenticatedContext().firestore();
  const editor=rulesEnv.authenticatedContext('writer',{siteEditor:true}).firestore();
  const id=crypto.randomBytes(32).toString('hex');
  const page=client=>doc(client,'editorialPages',id);
  const live=doc(editor,'editoriale','public');
  const row={payload:'[]',createdAt:serverTimestamp()};
  await assertFails(setDoc(page(visitor),row));
  await assertSucceeds(setDoc(page(editor),row));
  await assertFails(setDoc(page(editor),row));
  await assertFails(getDoc(page(visitor)));
  const legacy={payload:'{"version":3,"items":[]}',revision:4,updatedAt:serverTimestamp()};
  await assertSucceeds(setDoc(live,{...legacy,layout:4,pageIds:[id]}));
  await assertSucceeds(getDoc(page(visitor)));
  await assertFails(setDoc(live,legacy));
  await assertSucceeds(setDoc(live,{...legacy,layout:4,pageIds:[]}));
  await assertFails(getDoc(page(visitor)));
});