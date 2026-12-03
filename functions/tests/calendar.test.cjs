const {test}=require('node:test');
const assert=require('node:assert/strict');
const {calendarUrl}=require('../email-calendar.cjs');
const {emailParams}=require('../email-payload.cjs');
const {sendAttendanceEmail}=require('../attendance.cjs');
const show={titolo:'DUE PARTITE',data:'2027-03-07T17:15:00Z',luogo:'Teatro Comunale Diana'};
test('calendar preserves winter/summer instants and explicit offsets, with no invented duration',()=>{
 for(const date of ['2027-03-07T17:15:00Z','2027-05-09T16:15:00Z','2026-11-28T20:45:00+01:00',{seconds:Date.parse('2027-03-07T17:15:00Z')/1000}]){
  const url=new URL(calendarUrl({}, {...show,data:date}));
  const ms=typeof date==='object'?date.seconds*1000:Date.parse(date);
  const expected=new Date(ms).toISOString().replace(/[-:]/g,'').replace('.000Z','Z');
  assert.equal(url.searchParams.get('dates'),`${expected}/${expected}`);
  assert.equal(url.searchParams.get('ctz'),'Europe/Rome');
 }
});
test('calendar encodes title/location safely and never exposes customer details',()=>{
 const p=emailParams({showTitle:show.titolo,email:'private@example.com',firstName:'Secret',seats:['24']},'private-id','customer','private@example.com',{...show,titolo:'Teatro & musica / è',luogo:"Auditorium Sant’Alfonso, sala A & B"});
 const url=new URL(p.calendar_url);
 assert.equal(url.searchParams.get('text'),'Teatro & musica / è');
 assert.equal(url.searchParams.get('location'),"Auditorium Sant’Alfonso, sala A & B");
 assert.doesNotMatch(p.calendar_url,/Secret|private|24/);
});
test('missing or ambiguous event data hides calendar instead of guessing',()=>{
 assert.equal(calendarUrl({},undefined),'');
 for(const data of [null,'','invalid','7 marzo 2027','2027-03-07T18:15:00'])assert.equal(calendarUrl({}, {...show,data}),'');
 for(const luogo of ['',undefined,'   '])assert.equal(calendarUrl({}, {...show,luogo}),'');
 assert.equal(calendarUrl({showDateTime:'2027-03-08T17:15:00Z'},show),'');
});
test('attendance provider payload retains confirmation action and adds working calendar',async()=>{
 const keys=['BREVO_API_KEY','BREVO_SENDER_EMAIL','ENABLE_EMAILS'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]])),fetch=global.fetch;
 for(const k of keys)process.env[k]='fixture';
 process.env.ENABLE_EMAILS='true';
 let payload;global.fetch=async(_url,o)=>{payload=JSON.parse(o.body);return {ok:true};};
 try {
  await sendAttendanceEmail({showTitle:show.titolo,email:'fixture@example.com'},'fixture','https://example.com/confirm',Date.parse('2027-03-06T17:15:00Z'),show);
  assert.ok(payload.htmlContent.includes('href="https://example.com/confirm"'));
  assert.match(payload.htmlContent,/Conferma la presenza/);
  const url=payload.htmlContent.match(/href="(https:\/\/calendar[^"]+)"/)[1].replaceAll('&amp;', '&');
  assert.equal(new URL(url).searchParams.get('location'),show.luogo);
 }finally{global.fetch=fetch;for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}
});
