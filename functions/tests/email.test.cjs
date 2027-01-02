const {test}=require('node:test');
const assert=require('node:assert/strict');
const {deliverEmail}=require('../email.cjs');
const {emailParams}=require('../email-payload.cjs');
const {renderConfirmation}=require('../brevo.cjs');
const {validateSettings}=require('../site-settings.cjs');
test('booking sends three independent emails and only retries the failed recipient',async()=>{
 const prior={...process.env}, oldFetch=global.fetch;
 Object.assign(process.env,{ENABLE_EMAILS:'true',BREVO_API_KEY:'fixture',BREVO_SENDER_EMAIL:'sender@example.com',PUBLIC_SITE_ORIGIN:'https://diana.example'});
 const configured={companyEmail:'company@example.com',boxOfficeEmail:'diana@example.com'};
 const booking={paymentMethod:'cash',email:'guest@example.com',showTitle:'Prova',seats:['A1']};
 const job={notifyAdmin:true,pending:true};
 const jobRef={update:async patch=>Object.assign(job,patch)};
 const db={collection:name=>({doc:()=>name==='emailJobs'?jobRef:{get:async()=>({exists:true,data:()=>name==='sitePrivate'?configured:booking})}}),
   runTransaction:async fn=>fn({get:async()=>({data:()=>({...job})}),update:(_r,p)=>Object.assign(job,p)})};
 const calls=[];
 let fail=true;
 global.fetch=async(_,options)=>{
   const payload=JSON.parse(options.body);calls.push(payload);
   return {ok:!fail||payload.to[0].email!==configured.boxOfficeEmail,status:429};
 };
 const run=()=>deliverEmail(db,'fixture',{managementLink:async()=>'https://example.com/manage'});
 try {
   await run();
   assert.deepEqual(calls.map(x=>x.to[0].email).sort(),[configured.companyEmail,configured.boxOfficeEmail,booking.email].sort());
   for (const {htmlContent,replyTo,sender} of calls) {
     assert.equal(sender.email,'sender@example.com');
     assert.deepEqual(replyTo,{name:'Artenauta Teatro',email:'infoartenautateatro@gmail.com'});
     assert.deepEqual(htmlContent.match(/mailto:[^"]+/g),['mailto:infoartenautateatro@gmail.com']);
     assert.match(htmlContent,/Scrivi ad Artenauta/);
     assert.doesNotMatch(htmlContent,/teatrocomunalediananocera@gmail\.com/i);
     assert.ok(htmlContent.includes('src="https://diana.example/logo-compagnia.png"'));
     assert.match(htmlContent,/alt="Artenauta Teatro"/);
     assert.match(htmlContent,/Teatro Comunale Diana/);
   }
   assert.equal(job.customerSent,true);assert.equal(job.companySent,true);assert.equal(job.boxOfficeSent,undefined);assert.equal(job.pending,true);
   assert.match(calls.find(x=>x.to[0].email===booking.email).htmlContent,/Codice prenotazione/);
   fail=false;
   await run(); await run();
   assert.equal(calls.length,4);assert.equal(calls.at(-1).to[0].email,configured.boxOfficeEmail);
   assert.equal(job.boxOfficeSent,true);assert.equal(job.pending,false);
   Object.assign(job,{notifyAdmin:false,customerSent:false});
   await run();assert.equal(calls.length,5);assert.equal(calls.at(-1).to[0].email,booking.email);
 }finally{
   global.fetch=oldFetch;
   for(const key of ['ENABLE_EMAILS','BREVO_API_KEY','BREVO_SENDER_EMAIL','PUBLIC_SITE_ORIGIN']) if(prior[key]===undefined)delete process.env[key];else process.env[key]=prior[key];
 }
});
test('attendance and cancellation messages use Artenauta for replies and contact links',async t=>{
 const {sendAttendanceEmail}=require('../attendance.cjs');
 const {cancellationParams}=require('../cancellation-email.cjs');
 const {sendAdminEmail}=require('../brevo.cjs');
 const payloads=[];
 const config={ENABLE_EMAILS:'true',BREVO_API_KEY:'fixture',BREVO_SENDER_EMAIL:'sender@example.com'};
 const prior={...process.env};
 t.after(()=>{for(const key of Object.keys(config))if(prior[key]===undefined)delete process.env[key];else process.env[key]=prior[key];});
 Object.assign(process.env,config);
 t.mock.method(global,'fetch',async(url,options)=>{payloads.push(JSON.parse(options.body));return {ok:true};});
 const booking={showTitle:'Prova',showDateTime:'2099-01-05T19:00:00Z',seats:['A1'],paymentMethod:'cash',status:'manual_unpaid',email:'guest@example.com'};
 await sendAttendanceEmail(booking,'test','https://example.com/confirm',Date.now()+3600000);
 await sendAdminEmail(cancellationParams({booking,bookingId:'test'},'private@example.com'));
 assert.deepEqual(payloads.map(p=>p.to[0].email),['guest@example.com','private@example.com']);
 for(const payload of payloads){
   assert.equal(payload.replyTo.email,'infoartenautateatro@gmail.com');
   assert.deepEqual(payload.htmlContent.match(/mailto:[^"]+/g),['mailto:infoartenautateatro@gmail.com']);
 }
});

test('settings validate generated images and distinct email addresses',()=>{
 const settings={poster:'data:image/jpeg;base64,ABC=',companyEmail:'company@example.com',boxOfficeEmail:'diana@example.com'};
 assert.deepEqual(validateSettings(settings),settings);
 assert.throws(()=>validateSettings({...settings,poster:'https://example.com/fake'}));
 assert.throws(()=>validateSettings({...settings,boxOfficeEmail:settings.companyEmail}));
});

test('paid Diana confirmations show the booking summary without a printable pass',()=>{
 const managementUrl='https://diana.example/manageBooking?id=x&token=y';
 const details={showTitle:'Teatro & musica <script>',showDateTime:'2027-01-15T19:30:00Z',seats:['C15','C16'],amountTotal:2400};
 for(const source of ['admin_manual','stripe']){
  const html=renderConfirmation(emailParams({...details,source,status:'paid'},'booking-id','customer','x@example.com',undefined,managementUrl));
  assert.match(html,/Prenotazione confermata/);
  assert.match(html,/Pagamento ricevuto/);
  assert.match(html,/Vedi la prenotazione/);
  assert.ok(html.includes('https://diana.example/manageBooking?id=x&amp;token=y'));
  assert.match(html,/Teatro &amp; musica &lt;script&gt;/);
  assert.doesNotMatch(html,/stampa|auditoriumTicket|{{/i);
 }
 for(const status of ['manual_paid','manual_unpaid']){
  const params=emailParams({...details,source:'admin_manual',status,paymentMethod:'cash',amountTotal:2300},'booking-id','customer','x@example.com',undefined,managementUrl);
  assert.match(params.importo_totale,/23,00/);
  assert.equal(params.email_cta_label,'Gestisci la prenotazione');
  if(status==='manual_paid')assert.match(params.email_intro,/ricevuto al botteghino/);
 }
});

test('only the box office confirmation omits method, prices and discounts from subject and body',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../booking_admin_notification.html'),'utf8');
 for(const paymentMethod of ['cash','online']){
   const b={showTitle:'Prova',showDateTime:'2099-01-02T18:00:00Z',seats:['A1'],firstName:'Mario',lastName:'Rossi',
     amountTotal:1300,paymentMethod,status:paymentMethod==='cash'?'manual_unpaid':'paid',beyondOnlineLimit:true,
     seatPrices:{A1:{label:'Ridotto',amountCents:1300,category:'under25',topUpCents:200}}};
   for(const kind of ['customer','company','boxoffice']){
     const params=emailParams(b,'booking-1',kind,'test@example.com');
     const text=params.oggetto_email+' '+renderConfirmation(params,kind==='customer'?undefined:source);
     assert.match(text,/Mario Rossi/);
     assert.match(text,/Fila A/);
     if(kind==='boxoffice'){
       assert.match(text,/Prenotazione confermata/);
       assert.doesNotMatch(text,/pagamento|pagat|pagare|cassa|online|ridotto|13,00|2,00|€|\{\{/i);
     }else{
       assert.match(text,/13,00/);
       assert.match(text,paymentMethod==='cash'?/Cassa/i:/Online/i);
     }
   }
 }
});
