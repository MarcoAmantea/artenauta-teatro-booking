'use strict';
const {sendSpectatorEmail}=require('./brevo.cjs');
const crypto=require('node:crypto');
const M=require('./model.cjs');
const {emailParams}=require('./email-payload.cjs');
const {formatEmailDate}=require('./email-format.cjs');
const DAY=24*60*60*1000;
const eligible=b=>!!b && b.paymentMethod==='cash' && b.status==='manual_unpaid' && b.pagato!==true && !b.accredito;
const hash=token=>crypto.createHash('sha256').update(token).digest('hex');
const withoutDeadline=r=>{const {expiresAtMs,...rest}=r;return rest;};
const date=formatEmailDate;
async function sendAttendanceEmail(booking,id,url,deadline,show) {
  if(process.env.ENABLE_EMAILS!=='true')M.fail('Invio email disabilitato.');
  const message=`Conferma la tua presenza entro il ${date(deadline)}. Apri questo link e premi Confermo la presenza: ${url} . Senza conferma entro 24 ore dall’invio la prenotazione sarà annullata e i posti saranno liberati. Il pagamento rimane in cassa. Non rispondere a questa email: utilizza il link.`;
  const params={...emailParams(booking,id,'customer',booking.email,show),booking_status:message,oggetto_email:`Conferma la presenza · ${booking.showTitle}`,confirmation_url:url,confirmation_deadline:date(deadline),confirmation_message:message,
    email_heading:'Confermi la tua presenza?',email_eyebrow:'La tua risposta è richiesta',
    email_intro:'Per mantenere i tuoi posti, apri il link e conferma la presenza entro 24 ore dall’invio.',
    email_note:'Senza conferma entro la scadenza la prenotazione sarà annullata e i posti saranno liberati. Il pagamento rimane in cassa.',
    email_cta_label:'Conferma la presenza',email_cta_url:url,is_attendance_request:true};
  await sendSpectatorEmail(params);
}
function makeAttendance({enabled=true,requirePriorNotice=false,db,store,send=sendAttendanceEmail,now=Date.now,baseUrl}) {
  const requestRef=id=>db.collection('attendanceRequests').doc(M.id(id));
  const bookingRef=id=>db.collection('prenotazioni').doc(M.id(id));
  async function request(id) {
    if(!enabled)M.fail('Le richieste di conferma presenza sono disattivate.');
    const bRef=bookingRef(id),rRef=requestRef(id),snapshot=await bRef.get();
    if(!snapshot.exists)M.fail('Prenotazione non disponibile');
    const showId=snapshot.data().showId,token=crypto.randomBytes(32).toString('hex'),tokenHash=hash(token),started=now();
    const prepared=await store.mutate(showId,[bRef,rRef],ctx=>{
      const [b,r]=ctx.docs;
      if(!eligible(b))M.fail('La richiesta è riservata alle prenotazioni con pagamento in cassa ancora non pagate.');
      if(requirePriorNotice && b.attendanceNoticeAccepted!==true)M.fail('La prenotazione non prevedeva la conferma di presenza. Contatta direttamente lo spettatore.');
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email || ''))M.fail('Questa prenotazione non ha un’email valida.');
      if(!Number.isFinite(M.millis(ctx.show.data)) || M.millis(ctx.show.data)<=started+DAY)M.fail('Mancano meno di 24 ore allo spettacolo: contatta direttamente lo spettatore.');
      if(r?.status==='pending' || r?.status==='confirmed')return {existing:true,status:r.status};
      if(r?.status==='sending' && started-r.startedAtMs<120000)M.fail('Invio già in corso. Attendi e aggiorna.');
      ctx.set(rRef,{bookingId:id,showId,status:'sending',tokenHash,startedAtMs:started,name:[b.firstName||b.nome,b.lastName||b.cognome].filter(Boolean).join(' '),seats:b.seats,email:b.email});
      return {booking:b,show:ctx.show};
    });
    if(prepared.existing)return prepared;
    const url=`${baseUrl}?id=${encodeURIComponent(id)}&token=${token}`;
    try {
      await send(prepared.booking,id,url,started+DAY,prepared.show);
      return await store.mutate(showId,[bRef,rRef],ctx=>{
        const [b,r]=ctx.docs;
        if(r?.tokenHash!==tokenHash)M.fail('La richiesta è stata sostituita.');
        if(!eligible(b)){ctx.set(rRef,{...r,status:'superseded'});return {status:'superseded'};}
        // Start the countdown only after the provider has accepted the email.
        const sentAtMs=now(),expiresAtMs=sentAtMs+DAY;
        ctx.set(rRef,{...r,status:'pending',sentAtMs,expiresAtMs});
        ctx.set(bRef,{...b,attendanceStatus:'pending',attendanceDeadline:expiresAtMs});
        return {status:'pending',expiresAtMs};
      });
    }catch(error){
      await db.runTransaction(async tx=>{const snap=await tx.get(rRef),r=snap.data();if(r?.tokenHash===tokenHash && r.status==='sending')tx.set(rRef,{...r,status:'failed'});});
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
      if(now()>=current.expiresAtMs)return {status:'expired'};
      if(confirm){
        ctx.set(rRef,{...withoutDeadline(current),status:'confirmed',confirmedAtMs:now()});
        ctx.set(bookingRef(id),{...b,attendanceStatus:'confirmed',attendanceDeadline:null});
        return {status:'confirmed'};
      }
      return {status:'pending',title:ctx.show.titolo,seats:b.seats,deadline:current.expiresAtMs};
    });
  }
  async function expire(id) {
    if(!enabled)return false;
    const rRef=requestRef(id),snap=await rRef.get(),r=snap.data();
    if(!r)return false;
    return store.mutate(r.showId,[bookingRef(id),rRef],ctx=>{
      const [b,current]=ctx.docs;
      if(!current || current.status!=='pending' || current.expiresAtMs>now())return false;
      if(!eligible(b)){
        ctx.set(rRef,{...withoutDeadline(current),status:b?'superseded':'cancelled'});return false;
      }
      M.release(ctx.claims,'booking',id);
      ctx.delete(bookingRef(id));
      // Keep a private audit trail, including the cancelled booking, for the staff.
      ctx.set(rRef,{...withoutDeadline(current),status:'expired',cancelledAtMs:now(),cancelledBooking:b});
      return true;
    });
  }
  async function sweep() {
    if(!enabled)return {checked:0,cancelled:0};
    const expired=await db.collection('attendanceRequests').where('expiresAtMs','<=',now()).orderBy('expiresAtMs').limit(100).get();
    let cancelled=0;
    for(const doc of expired.docs){try{if(await expire(doc.id))cancelled++;}catch(error){console.error('Attendance expiry failed',doc.id);}}
    return {checked:expired.size,cancelled};
  }
  async function list(showId) {
    M.id(showId);
    const snap=await db.collection('attendanceRequests').where('showId','==',showId).get();
    return snap.docs.map(doc=>{const r=doc.data();return {id:doc.id,name:r.name,seats:r.seats,status:r.status,deadline:r.expiresAtMs || null,sentAtMs:r.sentAtMs || null};});
  }
  async function revoke(id) {
    const rRef=requestRef(id),snap=await rRef.get(),r=snap.data();
    if(!r)M.fail('Richiesta non disponibile');
    return store.mutate(r.showId,[bookingRef(id),rRef],ctx=>{
      const [b,current]=ctx.docs;
      if(current?.status!=='pending')M.fail('La richiesta non è più in attesa.');
      ctx.set(rRef,{...withoutDeadline(current),status:'revoked'});
      if(b)ctx.set(bookingRef(id),{...b,attendanceStatus:'revoked',attendanceDeadline:null});
      return {ok:true};
    });
  }
  return {request,resolve,expire,sweep,list,revoke};
}
module.exports={makeAttendance,sendAttendanceEmail,eligible,DAY};
