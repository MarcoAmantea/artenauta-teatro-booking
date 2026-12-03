'use strict';
const {sendSpectatorEmail}=require('./brevo.cjs');
const crypto=require('node:crypto');
const M=require('./model.cjs');
const {emailParams}=require('./email-payload.cjs');
const {formatEmailDate}=require('./email-format.cjs');
const DAY=24*60*60*1000;
const DISPATCH_LIMIT=24;
const invalidEmail=email=>!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || ''));
const eligible=b=>Array.isArray(b?.seats) && b.seats.length>0;
const unpaidCash=b=>b.paymentMethod==='cash' && b.status==='manual_unpaid' && b.pagato!==true && !b.accredito;
const responseDeadline=r=>r.respondByMs ?? r.expiresAtMs ?? (Number.isFinite(r.sentAtMs) ? r.sentAtMs + DAY : null);
const hash=token=>crypto.createHash('sha256').update(token).digest('hex');
const withoutDeadline=r=>{const {expiresAtMs,...rest}=r;return rest;};
const withoutDispatch=r=>{const {dispatchAfterMs,...rest}=r;return rest;};
const date=formatEmailDate;
async function sendAttendanceEmail(booking,id,url,respondByMs,show) {
  if(process.env.ENABLE_EMAILS!=='true')M.fail('Invio email disabilitato.');
  const deadline=date(respondByMs);
  const message='Ti chiediamo di rispondere entro ' + deadline + '. I tuoi posti restano riservati.';
  const params={...emailParams(booking,id,'customer',booking.email,show),booking_status:message,oggetto_email:'Conferma la presenza · '+booking.showTitle,confirmation_url:url,confirmation_deadline:deadline,confirmation_message:message,
    email_heading:'Confermi la tua presenza?',email_eyebrow:'Teatro Comunale Diana',
    email_intro:'Facci sapere se verrai allo spettacolo. Ti basta premere il pulsante qui sotto.',
    email_note:'Se non riceviamo una risposta, il botteghino potrà contattarti al numero della prenotazione. I tuoi posti restano riservati.',
    email_cta_label:'Conferma la presenza',email_cta_url:url,is_attendance_request:true};
  await sendSpectatorEmail(params);
}
function makeAttendance({enabled=true,db,store,send=sendAttendanceEmail,now=Date.now,baseUrl}) {
  const requestRef=id=>db.collection('attendanceRequests').doc(M.id(id));
  const bookingRef=id=>db.collection('prenotazioni').doc(M.id(id));
  const canQueue=(r,at)=>!r || !['queued','pending','confirmed'].includes(r.status) && (r.status!=='sending' || at-r.startedAtMs>=120000);

  async function queue(showId,scope='cash') {
    if(!enabled)M.fail('Le richieste di conferma presenza sono disattivate.');
    if(!['cash','all'].includes(scope))M.fail('Gruppo di spettatori non valido.');
    const showRef=db.collection('spettacoli').doc(M.id(showId));
    const reservations=db.collection('prenotazioni').where('showId','==',showId);
    const requests=db.collection('attendanceRequests').where('showId','==',showId);
    return db.runTransaction(async tx=>{
      const [showSnap,bookings,current]=await Promise.all([tx.get(showRef),tx.get(reservations),tx.get(requests)]);
      if(!showSnap.exists || !(M.millis(showSnap.data().data)>now()))M.fail('Scegli uno spettacolo futuro.');
      const existing=new Map(current.docs.map(doc=>[doc.id,doc.data()]));
      const at=now();
      let queued=0;
      for(const doc of bookings.docs){
        const b=doc.data();
        if(!eligible(b)||(scope==='cash'&&!unpaidCash(b))||invalidEmail(b.email)||!canQueue(existing.get(doc.id),at))continue;
        tx.set(requestRef(doc.id),{bookingId:doc.id,showId,status:'queued',dispatchAfterMs:at,scope,attempts:0,
          name:[b.firstName||b.nome,b.lastName||b.cognome].filter(Boolean).join(' '),seats:b.seats});
        queued++;
      }
      return {queued};
    });
  }

  async function request(id,{fromQueue=false}={}) {
    if(!enabled)M.fail('Le richieste di conferma presenza sono disattivate.');
    const bRef=bookingRef(id),rRef=requestRef(id),snapshot=await bRef.get();
    if(!snapshot.exists)M.fail('Prenotazione non disponibile');
    const showId=snapshot.data().showId,token=crypto.randomBytes(32).toString('hex'),tokenHash=hash(token),started=now();
    const prepared=await store.mutate(showId,[bRef,rRef],ctx=>{
      const [b,r]=ctx.docs;
      if((fromQueue && r?.status!=='queued') || (!fromQueue && r?.status==='queued'))
        return {existing:true,status:r?.status || 'cancelled'};
      if(!eligible(b))M.fail('Prenotazione non disponibile.');
      if(fromQueue && r.scope==='cash' && !unpaidCash(b))M.fail('Il pagamento è già stato registrato.');
      if(invalidEmail(b.email))M.fail('Questa prenotazione non ha un’email valida.');
      const showTime=M.millis(ctx.show.data);
      if(!(showTime>started))M.fail('Lo spettacolo è già iniziato.');
      const respondByMs=Math.min(started+DAY,showTime);
      if(r?.status==='pending' || r?.status==='confirmed')return {existing:true,status:r.status};
      if(r?.status==='sending' && started-r.startedAtMs<120000)M.fail('Invio già in corso. Attendi e aggiorna.');
      ctx.set(rRef,{bookingId:id,showId,status:'sending',tokenHash,startedAtMs:started,...(fromQueue?{scope:r.scope??'cash',attempts:r.attempts+1,dispatchAfterMs:started+5*60*1000}:{}),name:[b.firstName||b.nome,b.lastName||b.cognome].filter(Boolean).join(' '),seats:b.seats,email:b.email});
      return {booking:b,show:ctx.show,respondByMs};
    });
    if(prepared.existing)return prepared;
    const url=`${baseUrl}?id=${encodeURIComponent(id)}&token=${token}`;
    try {
      await send(prepared.booking,id,url,prepared.respondByMs,prepared.show);
      return await store.mutate(showId,[bRef,rRef],ctx=>{
        const [b,r]=ctx.docs;
        if(r?.tokenHash!==tokenHash)M.fail('La richiesta è stata sostituita.');
        if(!eligible(b)){ctx.set(rRef,{...withoutDispatch(r),status:'superseded'});return {status:'superseded'};}
        const sentAtMs=now(),respondByMs=prepared.respondByMs;
        ctx.set(rRef,{...withoutDispatch(r),status:'pending',sentAtMs,respondByMs});
        ctx.set(bRef,{...b,attendanceStatus:'pending',attendanceDeadline:respondByMs});
        return {status:'pending',respondByMs};
      });
    }catch(error){
      await db.runTransaction(async tx=>{
        const r=(await tx.get(rRef)).data();
        if(r?.tokenHash!==tokenHash || r.status!=='sending')return;
        if(fromQueue && error.status===429 && r.attempts<3){
          tx.set(rRef,{...r,status:'queued',dispatchAfterMs:now()+15*60*1000});
        }else tx.set(rRef,{...withoutDispatch(r),status:'failed'});
      });
      throw error;
    }
  }
  async function resolve(id,token,confirm=false) {
    if(!enabled)return {status:'not_required'};
    if(typeof token!=='string' || !/^[a-f0-9]{64}$/.test(token))M.fail('Link non valido.');
    const rRef=requestRef(id),snap=await rRef.get(),r=snap.data();
    if(!r || r.tokenHash!==hash(token))M.fail('Link non valido.');
    return store.mutate(r.showId,[bookingRef(id),rRef],ctx=>{
      const [b,current]=ctx.docs;
      if(!current || current.tokenHash!==hash(token))M.fail('Link non valido.');
      if(current.status==='confirmed')return {status:'confirmed'};
      if(current.status!=='pending')return {status:current.status};
      if(!b)return {status:'cancelled'};
      if(!eligible(b))return {status:'superseded'};
      if(!(M.millis(ctx.show.data)>now()))return {status:'finished'};
      if(confirm){
        ctx.set(rRef,{...withoutDeadline(current),status:'confirmed',confirmedAtMs:now()});
        ctx.set(bookingRef(id),{...b,attendanceStatus:'confirmed',attendanceDeadline:null});
        return {status:'confirmed'};
      }
      return {status:'pending',title:ctx.show.titolo,seats:b.seats,deadline:responseDeadline(current),showTime:M.millis(ctx.show.data)};
    });
  }
  async function sweep() {
    if(!enabled)return {updated:0};
    // Keep the deployed scheduler name while removing legacy expiry fields safely.
    const legacy=await db.collection('attendanceRequests').where('expiresAtMs','<=',now()).orderBy('expiresAtMs').limit(100).get();
    let updated=0;
    for(const doc of legacy.docs){
      await db.runTransaction(async tx=>{
        const current=(await tx.get(doc.ref)).data();
        if(!Number.isFinite(current?.expiresAtMs) || current.expiresAtMs>now())return;
        tx.set(doc.ref,{...withoutDeadline(current),respondByMs:responseDeadline(current)});
      });
      updated++;
    }
    return {updated};
  }
  async function dispatch() {
    if(!enabled)return {processed:0};
    const queued=await db.collection('attendanceRequests').where('dispatchAfterMs','<=',now()).orderBy('dispatchAfterMs').limit(DISPATCH_LIMIT).get();
    for(let i=0;i<queued.docs.length;i+=4){
      await Promise.all(queued.docs.slice(i,i+4).map(async doc=>{
        if(doc.data().status==='sending'){
          await db.runTransaction(async tx=>{
            const current=(await tx.get(doc.ref)).data();
            // Avoid retrying a send automatically when delivery was not recorded.
            if(current?.status==='sending' && current.dispatchAfterMs<=now())
              tx.set(doc.ref,{...withoutDispatch(current),status:'failed'});
          });
          return;
        }
        try{await request(doc.id,{fromQueue:true});}
        catch(error){
          await db.runTransaction(async tx=>{
            const current=(await tx.get(doc.ref)).data();
            // Preserve any retry scheduled after a provider rate limit.
            if(current?.status==='queued' && current.dispatchAfterMs<=now()){
              tx.set(doc.ref,{...withoutDispatch(current),status:'skipped'});
            }
          });
        }
      }));
    }
    return {processed:queued.size};
  }
  async function list(showId) {
    M.id(showId);
    const snap=await db.collection('attendanceRequests').where('showId','==',showId).get();
    return snap.docs.map(doc=>{const r=doc.data();return {id:doc.id,name:r.name,seats:r.seats,status:r.status,deadline:responseDeadline(r),sentAtMs:r.sentAtMs || null};});
  }
  async function revoke(id) {
    const rRef=requestRef(id),snap=await rRef.get(),r=snap.data();
    if(!r)M.fail('Richiesta non disponibile');
    return store.mutate(r.showId,[bookingRef(id),rRef],ctx=>{
      const [b,current]=ctx.docs;
      if(current?.status!=='pending')M.fail('La richiesta non è più in attesa.');
      ctx.set(rRef,{...withoutDeadline(current),status:'revoked',respondByMs:null});
      if(b)ctx.set(bookingRef(id),{...b,attendanceStatus:'revoked',attendanceDeadline:null});
      return {ok:true};
    });
  }
  return {request,resolve,sweep,list,revoke,queue,dispatch};
}
module.exports={makeAttendance,sendAttendanceEmail,eligible,DAY};
