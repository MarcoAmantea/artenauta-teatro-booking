const {test,before,after}=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const {initializeApp,deleteApp}=require('firebase-admin/app');const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {makeStore}=require('../store.cjs');const {ensureManagementLink,makeManagement}=require('../booking-management.cjs');
const enabled=!!process.env.FIRESTORE_EMULATOR_HOST;let app,db,store;
before(()=>{if(enabled){app=initializeApp({projectId:'demo-booking-management'},'management');db=getFirestore(app);store=makeStore(db,FieldValue);}});after(async()=>{if(app)await deleteApp(app);});
const scenario=(name,fn)=>test(name,{skip:!enabled},fn);const DAY=86400000;
async function fixture(extra={},auditorium=false){
 const id=randomUUID(),showId=randomUUID(),clock={value:Date.parse('2030-01-01T12:00:00Z')};
 const seats=auditorium?['C15','C16']:['C4','C6'];const title=auditorium?'Prova Auditorium':'Zingari';
 await db.collection('spettacoli').doc(showId).set({titolo:title,data:new Date(clock.value+3*DAY).toISOString(),prezzoBase:1050,onlineBookingLimit:0});
 await db.collection('prenotazioni').doc(id).set({showId,showTitle:title,firstName:'Anna',lastName:'Rossi',seats,status:'manual_unpaid',paymentMethod:'cash',pagato:false,amountTotal:2000,...extra});
 await store.mutate(showId,[],()=>{});
 const url=await ensureManagementLink(db,id),token=new URL(url).searchParams.get('token');
 return {id,showId,url,token,clock,service:makeManagement({db,store,now:()=>clock.value}),booking:()=>db.collection('prenotazioni').doc(id).get()};
}
scenario('personal links are stable, unguessable and scoped to exactly one booking; GET has no writes',async()=>{
 const f=await fixture(),other=await fixture();assert.match(f.token,/^[a-f0-9]{64}$/);assert.equal(await ensureManagementLink(db,f.id),f.url);
 const before=await f.booking(),access=await db.collection('bookingManagementAccess').doc(f.id).get(),state=await db.collection('seatState').doc(f.showId).get();
 const r=await f.service.read(f.id,f.token);assert.equal(r.canCancel,true);assert.equal(r.amountTotal,2000);assert.equal(r.name,'Anna Rossi');assert.equal(r.email,undefined);
 await assert.rejects(f.service.read(other.id,f.token));await assert.rejects(f.service.cancel(f.id,'0'.repeat(64),r.revision));
 assert.equal((await f.booking()).updateTime.toMillis(),before.updateTime.toMillis());assert.equal((await db.collection('bookingManagementAccess').doc(f.id).get()).updateTime.toMillis(),access.updateTime.toMillis());assert.equal((await db.collection('seatState').doc(f.showId).get()).updateTime.toMillis(),state.updateTime.toMillis());
});
scenario('cancellation is atomic and idempotent, frees either venue and revokes attendance expiry',async()=>{
 for(const auditorium of [false,true]){
  const f=await fixture({},auditorium);await db.collection('attendanceRequests').doc(f.id).set({status:'pending',showId:f.showId,expiresAtMs:f.clock.value+DAY});await db.collection('emailJobs').doc(f.id).set({customerSent:true});
  const r=await f.service.read(f.id,f.token);const results=await Promise.all([f.service.cancel(f.id,f.token,r.revision),f.service.cancel(f.id,f.token,r.revision)]);assert.ok(results.every(r=>r.status==='cancelled'));
  assert.equal((await f.booking()).exists,false);assert.deepEqual((await db.collection('showAvailability').doc(f.showId).get()).data().reservedSeats,[]);
  const attendance=(await db.collection('attendanceRequests').doc(f.id).get()).data();assert.equal(attendance.status,'cancelled');assert.equal(attendance.expiresAtMs,undefined);assert.equal((await db.collection('bookingCancellations').doc(f.id).get()).data().booking.amountTotal,2000);assert.equal((await db.collection('emailJobs').doc(f.id).get()).exists,false);assert.equal((await f.service.read(f.id,f.token)).status,'cancelled');
 }
});
scenario('exact 48-hour boundary is allowed, later is blocked using server time',async()=>{
 const f=await fixture();f.clock.value+=DAY;const r=await f.service.read(f.id,f.token);assert.equal(r.canCancel,true);f.clock.value++;assert.equal((await f.service.cancel(f.id,f.token,r.revision)).canCancel,false);assert.equal((await f.booking()).exists,true);
});
scenario('paid online, complimentary and ambiguous manual bookings cannot cancel',async()=>{
 for(const patch of [{status:'paid',pagato:true,paymentMethod:'online'},{accredito:true},{paymentMethod:'manual'}]){
  const f=await fixture(patch),r=await f.service.read(f.id,f.token);assert.equal(r.canCancel,false);await f.service.cancel(f.id,f.token,r.revision);assert.equal((await f.booking()).exists,true);
 }
});
scenario('changed seats or show date require a fresh review; payment after review requires a new confirmation',async()=>{
 const f=await fixture(),r=await f.service.read(f.id,f.token);
 await db.collection('spettacoli').doc(f.showId).update({data:new Date(f.clock.value+4*DAY).toISOString()});assert.equal((await f.service.cancel(f.id,f.token,r.revision)).changed,true);
 const fresh=await f.service.read(f.id,f.token);await db.collection('prenotazioni').doc(f.id).update({pagato:true,status:'manual_paid'});assert.equal((await f.service.cancel(f.id,f.token,fresh.revision)).changed,true);assert.ok((await f.booking()).exists);
});
scenario('concurrent staff payment and cancellation cannot both succeed',async()=>{
 const f=await fixture(),r=await f.service.read(f.id,f.token),ref=db.collection('prenotazioni').doc(f.id);
 const results=await Promise.allSettled([f.service.cancel(f.id,f.token,r.revision),store.mutate(f.showId,[ref],ctx=>{if(!ctx.docs[0])throw new Error('Booking gone');ctx.set(ref,{...ctx.docs[0],pagato:true,status:'manual_paid'});return 'paid';})]);
 const b=await f.booking();if(b.exists){assert.equal(b.data().pagato,true);assert.notEqual(results[0].value?.status,'cancelled');}else{assert.equal(results[1].status,'rejected');assert.equal(results[0].value.status,'cancelled');}
});
scenario('admin deletion makes link unavailable without touching another booking',async()=>{
 const f=await fixture();await db.collection('prenotazioni').doc(f.id).delete();assert.equal((await f.service.read(f.id,f.token)).status,'unavailable');
});

scenario('partial cancellation commits only chosen releases and a single admin notice on concurrent retries',async()=>{
 const f=await fixture(), before=await f.service.read(f.id,f.token);
 const [release,keep]=before.seats;
 await Promise.all([1,2].map(()=>f.service.cancel(f.id,f.token,before.revision,[release])));
 const current=await f.service.read(f.id,f.token);
 assert.deepEqual(current.seats,[keep]);
 const seatMap=await db.collection('showAvailability').doc(f.showId).get();
 assert.deepEqual(seatMap.data().reservedSeats,[keep]);
 const jobs=await db.collection('cancellationEmailJobs').where('bookingId','==',f.id).get();
 assert.equal(jobs.size,1);
 assert.deepEqual(jobs.docs[0].data().booking.seats,[release]);
 assert.deepEqual(jobs.docs[0].data().remainingSeats,[keep]);
});

