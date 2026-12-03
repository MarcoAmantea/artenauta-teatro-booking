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
async function fixture(extra={},sendFailure=false){
 const showId=crypto.randomUUID(),id=crypto.randomUUID();let clock=Date.now(),messages=[];
 await db.collection('spettacoli').doc(showId).set({titolo:'Prova auditorium',data:'2099-01-01',prezzoBase:1200});
 await db.collection('prenotazioni').doc(id).set({showId,showTitle:'Prova auditorium',email:'fixture@example.com',firstName:'Test',lastName:'Locale',seats:['A1','A2'],status:'manual_unpaid',paymentMethod:'cash',...extra});
 const service=makeAttendance({db,store,now:()=>clock,baseUrl:'https://example.com/confirm',send:async(b,id,url)=>{if(sendFailure)throw new Error('provider unavailable');messages.push(url);}});
 return {id,showId,service,messages,advance:n=>{clock+=n;},getBooking:async()=>(await db.collection('prenotazioni').doc(id).get()).data(),getRequest:async()=>(await db.collection('attendanceRequests').doc(id).get()).data(),token:()=>new URL(messages[0]).searchParams.get('token')};
}
scenario('cash request is idempotent and starts a 24-hour deadline after successful send',async()=>{
 const f=await fixture();const r=await f.service.request(f.id);assert.equal(r.status,'pending');
 await f.service.request(f.id);assert.equal(f.messages.length,1);
 const request=await f.getRequest();assert.equal(request.respondByMs-request.sentAtMs,DAY);assert.equal(request.token,undefined);assert.notEqual(request.tokenHash,f.token());
 await assert.rejects(f.service.resolve(f.id,'a'.repeat(64),true),/Link/);
 const preview=await f.service.resolve(f.id,f.token());assert.equal(preview.status,'pending');assert.equal((await f.getRequest()).status,'pending');
});
scenario('explicit confirmation preserves seats even after deadline; repeated confirmation is harmless',async()=>{
 const f=await fixture();await f.service.request(f.id);assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'confirmed');
 f.advance(DAY+1000);await f.service.sweep();assert.ok(await f.getBooking());
 assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'confirmed');
});
scenario('unanswered requests keep their physical seats and accept a late confirmation',async()=>{
 const f=await fixture();await f.service.request(f.id);
 f.advance(DAY+1000);
 await f.service.sweep();
 assert.equal((await f.getRequest()).status,'pending');
 assert.deepEqual((await db.collection('showAvailability').doc(f.showId).get()).data().reservedSeats,['A1','A2']);
 const pending=await f.service.resolve(f.id,f.token());
 assert.equal(pending.deadline,(await f.getRequest()).respondByMs);
 assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'confirmed');
});
scenario('failed emails never start automatic cancellation',async()=>{
 const f=await fixture({},true);await assert.rejects(f.service.request(f.id),/provider/);f.advance(DAY*2);
 assert.equal((await f.getRequest()).status,'failed');await f.service.sweep();assert.ok(await f.getBooking());
});
scenario('paid and online spectators can confirm while missing-email bookings are skipped',async()=>{
 for(const patch of [{status:'paid',paymentMethod:'online'},{status:'manual_paid',pagato:true}]){
  const f=await fixture(patch);
  await f.service.request(f.id);
  assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'confirmed');
 }
 const missing=await fixture({email:''});
 await assert.rejects(missing.service.request(missing.id),/email valida/);
});
scenario('admin can withdraw a reminder while keeping the booking',async()=>{
 const f=await fixture();await f.service.request(f.id);await f.service.revoke(f.id);f.advance(DAY*2);
 await f.service.sweep();assert.ok(await f.getBooking());assert.equal((await f.service.resolve(f.id,f.token(),true)).status,'revoked');
});
scenario('a show within 24 hours still has an exact deadline in the request',async()=>{
 const f=await fixture(),start=Date.now()+DAY/2;
 await db.collection('spettacoli').doc(f.showId).update({data:new Date(start).toISOString()});
 await f.service.request(f.id);
 assert.equal((await f.getRequest()).respondByMs,start);
});
scenario('real email adapter passes a usable confirmation link through the existing template fields',async()=>{
 const keys=['ENABLE_EMAILS','BREVO_API_KEY','BREVO_SENDER_EMAIL'];
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]])),oldFetch=global.fetch;let payload;
 try{
  Object.assign(process.env,{ENABLE_EMAILS:'true',BREVO_API_KEY:'fixture',BREVO_SENDER_EMAIL:'sender@example.com'});
  global.fetch=async(url,options)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');payload=JSON.parse(options.body);return {ok:true};};
  const f=await fixture();const service=makeAttendance({db,store,baseUrl:'https://example.com/confirm'});
  await service.request(f.id);assert.deepEqual(payload.to,[{email:'fixture@example.com'}]);assert.match(payload.htmlContent,/Confermi la tua presenza/);
  assert.match(payload.htmlContent,/Rispondi entro [^<]+ alle \d{2}:\d{2}/);
  assert.doesNotMatch(payload.htmlContent,/sarà annullata|posti saranno liberati/);
  const url=new URL(payload.htmlContent.match(/href="(https:\/\/example.com\/confirm[^"]*)"/)[1].replaceAll('&amp;','&'));assert.equal(url.searchParams.get('id'),f.id);assert.match(url.searchParams.get('token'),/^[a-f0-9]{64}$/);
 }finally{global.fetch=oldFetch;for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});
scenario('legacy pending expirations become follow-up timestamps without releasing the seats',async()=>{
 const f=await fixture();await f.service.request(f.id);
 const request=await f.getRequest();
 await db.collection('attendanceRequests').doc(f.id).set({...request,respondByMs:null,expiresAtMs:request.sentAtMs+DAY});
 f.advance(DAY+1000);
 const [result,confirmation]=await Promise.all([f.service.sweep(),f.service.resolve(f.id,f.token(),true)]);
 assert.ok(result.updated===0||result.updated===1);
 assert.equal(confirmation.status,'confirmed');
 assert.ok(await f.getBooking());
 assert.equal((await f.getRequest()).expiresAtMs,undefined);
});

scenario('bulk requests are queued once independently of consent, with optional inclusion of paid bookings',async()=>{
 const cash=await fixture();
 const paidId=crypto.randomUUID();
 const b=await cash.getBooking();
 await db.collection('prenotazioni').doc(paidId).set({...b,status:'paid',paymentMethod:'online',pagato:true,seats:['B3']});
 const batches=await Promise.all([cash.service.queue(cash.showId),cash.service.queue(cash.showId)]);
 assert.equal(batches.reduce((sum,result)=>sum+result.queued,0),1);
 assert.equal(cash.messages.length,0);
 assert.equal((await cash.service.queue(cash.showId,'all')).queued,1);
 assert.equal((await cash.service.dispatch()).processed,2);
 assert.equal(cash.messages.length,2);
 assert.equal((await cash.service.dispatch()).processed,0);
 assert.equal((await cash.getRequest()).status,'pending');
 assert.equal((await db.collection('attendanceRequests').doc(paidId).get()).data().status,'pending');
 cash.advance(DAY+1000);
 await cash.service.sweep();
 assert.ok(await cash.getBooking());
 assert.ok((await db.collection('prenotazioni').doc(paidId).get()).exists);
});
