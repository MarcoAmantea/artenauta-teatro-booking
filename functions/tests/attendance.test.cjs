const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {makeStore}=require('../store.cjs');
const {makeAttendance,DAY}=require('../attendance.cjs');
const enabled=!!process.env.FIRESTORE_EMULATOR_HOST;
let app,db,store;
before(()=>{if(enabled){app=initializeApp({projectId:'demo-artenauta-attendance-tests'},'attendance');db=getFirestore(app);store=makeStore(db,FieldValue);}});
after(async()=>{if(app)await deleteApp(app);});
const scenario=(name,fn)=>test(name,{skip:!enabled},fn);
async function fixture(extra={},sendFailure=false,requirePriorNotice=false){
 const showId=crypto.randomUUID(),id=crypto.randomUUID();let clock=Date.now(),messages=[];
 await db.collection('spettacoli').doc(showId).set({titolo:'Prova auditorium',data:'2099-01-01',prezzoBase:1200});
 await db.collection('prenotazioni').doc(id).set({showId,showTitle:'Prova auditorium',email:'fixture@example.com',firstName:'Test',lastName:'Locale',seats:['A1','A2'],status:'manual_unpaid',paymentMethod:'cash',...extra});
 const service=makeAttendance({db,store,requirePriorNotice,now:()=>clock,baseUrl:'https://example.com/confirm',send:async(b,id,url)=>{if(sendFailure)throw new Error('provider unavailable');messages.push(url);}});
 return {id,showId,service,messages,advance:n=>{clock+=n;},getBooking:async()=>(await db.collection('prenotazioni').doc(id).get()).data(),getRequest:async()=>(await db.collection('attendanceRequests').doc(id).get()).data(),token:()=>new URL(messages[0]).searchParams.get('token')};
}
scenario('cash request is idempotent and starts a 24-hour deadline after successful send',async()=>{
 const f=await fixture();const r=await f.service.request(f.id);assert.equal(r.status,'pending');
 await f.service.request(f.id);assert.equal(f.messages.length,1);
 const request=await f.getRequest();assert.equal(request.expiresAtMs-request.sentAtMs,DAY);assert.equal(request.token,undefined);assert.notEqual(request.tokenHash,f.token());
 await assert.rejects(f.service.resolve(f.id,'a'.repeat(64),true),/Link/);
 const preview=await f.service.resolve(f.id,f.token());assert.equal(preview.status,'pending');assert.equal((await f.getRequest()).status,'pending');
});
scenario('explicit confirmation preserves seats even after deadline; repeated confirmation is harmless',async()=>{
 const f=await fixture();await f.service.request(f.id);assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'confirmed');
 f.advance(DAY+1000);assert.equal(await f.service.expire(f.id),false);assert.ok(await f.getBooking());
 assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'confirmed');
});
scenario('expiration releases physical seats atomically and keeps a private audit record',async()=>{
 const f=await fixture();await f.service.request(f.id);assert.equal(await f.service.expire(f.id),false);
 f.advance(DAY);assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'expired');assert.equal(await f.service.expire(f.id),true);
 assert.equal(await f.getBooking(),undefined);assert.equal((await f.getRequest()).cancelledBooking.paymentMethod,'cash');
 assert.deepEqual((await db.collection('showAvailability').doc(f.showId).get()).data().reservedSeats,[]);
 assert.equal(await f.service.expire(f.id),false);
});
scenario('failed emails never start automatic cancellation',async()=>{
 const f=await fixture({},true);await assert.rejects(f.service.request(f.id),/provider/);f.advance(DAY*2);
 assert.equal((await f.getRequest()).status,'failed');assert.equal(await f.service.expire(f.id),false);assert.ok(await f.getBooking());
});
scenario('paid, online and missing-email bookings cannot receive attendance requests',async()=>{
 for(const patch of [{status:'paid'},{status:'manual_paid'},{paymentMethod:'online'},{email:''}]){const f=await fixture(patch);await assert.rejects(f.service.request(f.id));assert.equal(f.messages.length,0);}
});
scenario('payment received after sending protects the booking from expiry',async()=>{
 const f=await fixture();await f.service.request(f.id);await db.collection('prenotazioni').doc(f.id).update({status:'manual_paid',pagato:true});f.advance(DAY+1);
 assert.equal(await f.service.expire(f.id),false);assert.ok(await f.getBooking());assert.equal((await f.getRequest()).status,'superseded');
});
scenario('admin can disable the deadline without deleting the booking',async()=>{
 const f=await fixture();await f.service.request(f.id);await f.service.revoke(f.id);f.advance(DAY*2);
 assert.equal(await f.service.expire(f.id),false);assert.ok(await f.getBooking());assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'revoked');
});
scenario('concurrent confirmation and expiry cannot both succeed',async()=>{
 const f=await fixture();await f.service.request(f.id);f.advance(DAY-1);
 const result=await Promise.all([f.service.resolve(f.id,f.token(),true),f.service.expire(f.id)]);
 assert.equal(result[0].status,'confirmed');assert.equal(result[1],false);assert.ok(await f.getBooking());
});
scenario('requests within 24 hours of the show are rejected',async()=>{
 const f=await fixture();await db.collection('spettacoli').doc(f.showId).update({data:new Date(Date.now()+DAY/2).toISOString()});await assert.rejects(f.service.request(f.id),/meno di 24 ore/);assert.equal(f.messages.length,0);
});
scenario('real email adapter passes a usable confirmation link through the existing template fields',async()=>{
 const keys=['ENABLE_EMAILS','BREVO_API_KEY','BREVO_SENDER_EMAIL'];
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]])),oldFetch=global.fetch;let payload;
 try{
  Object.assign(process.env,{ENABLE_EMAILS:'true',BREVO_API_KEY:'fixture',BREVO_SENDER_EMAIL:'sender@example.com'});
  global.fetch=async(url,options)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');payload=JSON.parse(options.body);return {ok:true};};
  const f=await fixture();const service=makeAttendance({db,store,baseUrl:'https://example.com/confirm'});
  await service.request(f.id);assert.deepEqual(payload.to,[{email:'fixture@example.com'}]);assert.match(payload.htmlContent,/Confermi la tua presenza/);
  const url=new URL(payload.htmlContent.match(/href="(https:\/\/example.com\/confirm[^"]*)"/)[1].replaceAll('&amp;','&'));assert.equal(url.searchParams.get('id'),f.id);assert.match(url.searchParams.get('token'),/^[a-f0-9]{64}$/);
 }finally{global.fetch=oldFetch;for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});
scenario('scheduled sweep finds expired requests and frees seats without an open browser',async()=>{
 const f=await fixture();await f.service.request(f.id);f.advance(DAY+1000);const result=await f.service.sweep();assert.ok(result.cancelled>=1);assert.equal(await f.getBooking(),undefined);
});


scenario('attendance expiry can only be requested for an unpaid reservation with prior notice',async()=>{
 const legacy=await fixture({},false,true);
 await assert.rejects(legacy.service.request(legacy.id),/non prevedeva la conferma/);
 assert.equal(legacy.messages.length,0);
 const accepted=await fixture({attendanceNoticeAccepted:true},false,true);
 await accepted.service.request(accepted.id);
 accepted.advance(DAY+1000);
 assert.equal(await accepted.service.expire(accepted.id),true);
 assert.equal(await accepted.getBooking(),undefined);
});

scenario('a bulk request is queued once, with expiration only for bookings with prior notice',async()=>{
 const accepted=await fixture({attendanceNoticeAccepted:true},false,true);
 const legacyId=crypto.randomUUID();
 const paidId=crypto.randomUUID();
 const b=await accepted.getBooking();
 await db.collection('prenotazioni').doc(legacyId).set({...b,attendanceNoticeAccepted:false,seats:['B1']});
 await db.collection('prenotazioni').doc(paidId).set({...b,status:'manual_paid',pagato:true,seats:['B3']});
 const batches=await Promise.all([accepted.service.queue(accepted.showId),accepted.service.queue(accepted.showId)]);
 assert.equal(batches.reduce((sum,result)=>sum+result.queued,0),2);
 assert.equal(accepted.messages.length,0);
 assert.equal((await accepted.service.dispatch()).processed,2);
 assert.equal(accepted.messages.length,2);
 assert.equal((await accepted.service.dispatch()).processed,0);
 const old=(await db.collection('attendanceRequests').doc(legacyId).get()).data();
 assert.equal(old.status,'pending');
 assert.equal(old.expiresAtMs,undefined);
 const legacyToken=new URL(accepted.messages.find(msg=>msg.includes(legacyId))).searchParams.get('token');
 assert.equal((await accepted.service.resolve(legacyId,legacyToken)).deadline,null);
 accepted.advance(DAY+1000);
 assert.equal(await accepted.service.expire(legacyId),false);
 assert.equal(await accepted.service.expire(accepted.id),true);
 assert.equal((await accepted.service.resolve(legacyId,legacyToken,true)).status,'confirmed');
 assert.ok((await db.collection('prenotazioni').doc(paidId).get()).exists);
});

scenario('a reminder sent less than 24 hours before the show keeps the reservation',async()=>{
 const f=await fixture({attendanceNoticeAccepted:true},false,true);
 await db.collection('spettacoli').doc(f.showId).update({data:new Date(Date.now()+DAY/2).toISOString()});
 assert.equal((await f.service.queue(f.showId)).queued,1);
 await f.service.dispatch();
 assert.equal((await f.getRequest()).expiresAtMs,undefined);
 assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'confirmed');
});
