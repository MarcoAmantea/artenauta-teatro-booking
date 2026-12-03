const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {normalizeSmsPhone,smsBody,makeSms}=require('../sms.cjs');
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getFirestore,Timestamp}=require('firebase-admin/firestore');
const enabled=!!process.env.FIRESTORE_EMULATOR_HOST;
let app,db;
before(()=>{if(enabled){app=initializeApp({projectId:'demo-artenauta-booking'},'sms-tests');db=getFirestore(app);}});
after(async()=>{if(app)await deleteApp(app);});
const env={ENABLE_SMS:'true',TWILIO_ACCOUNT_SID:'AC'+'a'.repeat(32),TWILIO_AUTH_TOKEN:'fake',TWILIO_MESSAGING_SERVICE_SID:'MG'+'b'.repeat(32)};
const booking={phone:'333 123 4567',status:'manual_unpaid',paymentMethod:'cash',showTitle:'Zingari',showDateTime:'2026-11-15T17:15:00Z',seats:['24','S-1'],amountTotal:2000};
const accepted=()=>({ok:true,status:201,json:async()=>({sid:'SM'+'c'.repeat(32),status:'queued'})});
async function fixture(extra={},job={}){const id=randomUUID();await db.collection('prenotazioni').doc(id).set({...booking,...extra});await db.collection('smsJobs').doc(id).set({status:'pending',createdAt:Timestamp.now(),...job});return id;}
const state=async id=>(await db.collection('smsJobs').doc(id).get()).data();
const scenario=(name,fn)=>test(name,{skip:!enabled},fn);
test('SMS normalizes Italian and international phones and rejects malformed destinations',()=>{
 assert.equal(normalizeSmsPhone('333 123 4567'),'+393331234567');assert.equal(normalizeSmsPhone('0039 3331234567'),'+393331234567');assert.equal(normalizeSmsPhone('+44 7700 900123'),'+447700900123');
 for(const n of ['000','abc','333+1234567','123456789','+123'])assert.throws(()=>normalizeSmsPhone(n));
});
test('SMS uses Rome time, seat rows, chairs and actual discounted cash amount',()=>{
 const body=smsBody(booking);assert.match(body,/18:15/);assert.match(body,/Fila 3/);assert.match(body,/Poltrona 24/);assert.match(body,/Sedia 1/);assert.match(body,/20,00/);assert.match(body,/48 ore/);
 assert.match(smsBody({...booking,paymentMethod:'online'}),/Pagato online/);
});
scenario('concurrent and repeated events submit exactly one SMS; accepted is not delivered',async()=>{
 const id=await fixture();let calls=0;
 const deliver=makeSms({db,env,send:async(url,options)=>{calls++;assert.match(url,/api.twilio.com/);const form=new URLSearchParams(options.body);assert.equal(form.get('To'),'+393331234567');assert.match(form.get('Body'),/20,00/);return accepted();}});
 await Promise.all([deliver(id),deliver(id)]);await deliver(id);assert.equal(calls,1);assert.equal((await state(id)).status,'accepted');
});
scenario('disabled SMS, invalid numbers, deleted and old bookings never contact provider',async()=>{
 let calls=0;const send=async()=>{calls++;return accepted();};
 await makeSms({db,env:{},send})(await fixture());
 const invalid=await fixture({phone:'000'});await makeSms({db,env,send})(invalid);assert.equal((await state(invalid)).status,'invalid_phone');
 const gone=await fixture();await db.collection('prenotazioni').doc(gone).delete();await makeSms({db,env,send})(gone);
 const old=await fixture({},{createdAt:Timestamp.fromMillis(Date.now()-2*86400000)});await makeSms({db,env,send})(old);assert.equal((await state(old)).status,'cancelled');assert.equal(calls,0);
});
scenario('uncertain network outcome is recorded and never blindly resent',async()=>{
 const id=await fixture();let calls=0;const deliver=makeSms({db,env,send:async()=>{calls++;throw new Error('timeout');}});
 await deliver(id);await deliver(id);assert.equal(calls,1);assert.equal((await state(id)).status,'unknown');
});
scenario('explicit rate limits retry safely; provider rejections do not loop',async()=>{
 const id=await fixture();let calls=0;const deliver=makeSms({db,env,send:async()=>++calls===1?{ok:false,status:429}:accepted()});
 await assert.rejects(deliver(id),/rate limited/);await deliver(id);assert.equal(calls,2);assert.equal((await state(id)).status,'accepted');
 const rejected=await fixture();const deny=makeSms({db,env,send:async()=>({ok:false,status:400})});await deny(rejected);assert.equal((await state(rejected)).status,'rejected');
});
scenario('interrupted dispatch is flagged for review instead of duplicated',async()=>{
 const id=await fixture({},{status:'dispatching',startedAtMs:Date.now()-400000});await makeSms({db,env,send:async()=>{throw new Error('Must not send');}})(id);assert.equal((await state(id)).status,'unknown');
});
