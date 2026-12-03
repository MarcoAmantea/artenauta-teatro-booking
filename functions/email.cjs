'use strict';
const {sendSpectatorEmail,sendAdminEmail}=require('./brevo.cjs');
const {Timestamp,FieldValue}=require('firebase-admin/firestore');
const {emailParams}=require('./email-payload.cjs');
const {ensureManagementLink}=require('./booking-management.cjs');
const {recipients}=require('./site-settings.cjs');
const isComplete=job=>job.customerSent && (!job.notifyAdmin || (job.companySent && job.boxOfficeSent));
async function deliverEmail(db,bookingId,{managementLink=ensureManagementLink}={}) {
  if(process.env.ENABLE_EMAILS!=='true')return;
  const jobRef=db.collection('emailJobs').doc(bookingId);
  const claimed=await db.runTransaction(async tx=>{
    const snap=await tx.get(jobRef),job=snap.data();
    if(!job || isComplete(job) || job.leaseUntil?.toMillis()>Date.now())return null;
    tx.update(jobRef,{leaseUntil:Timestamp.fromMillis(Date.now()+120000),attempts:FieldValue.increment(1)});
    return job;
  });
  if(!claimed)return;
  try{
    const snap=await db.collection('prenotazioni').doc(bookingId).get();
    if(!snap.exists){await jobRef.delete();return;}
    const b=snap.data();
    let show;
    // Calendar enrichment must never prevent the booking confirmation delivery.
    if(typeof b.showId==='string' && b.showId && !b.showId.includes('/')) {
      try {const s=await db.collection('spettacoli').doc(b.showId).get();if(s.exists)show=s.data();}
      catch {console.warn('Dati calendario non disponibili');}
    }
    const failures=[];
    const tasks=[];
    const result={...claimed};
    const deliver=(field,label,send)=>tasks.push((async()=>{
      try {
        await send();
        await jobRef.update({[field]:true});
        result[field]=true;
      } catch(error) {
        failures.push(label+': '+error.message);
      }
    })());
    if (!claimed.customerSent) {
      deliver('customerSent','Spettatore',async()=>{
        const managementUrl=await managementLink(db,bookingId);
        await sendSpectatorEmail(emailParams(b,bookingId,'customer',b.email,show,managementUrl));
      });
    }
    if (claimed.notifyAdmin && (!claimed.companySent || !claimed.boxOfficeSent)) {
      try {
        const {companyEmail,boxOfficeEmail}=await recipients(db);
        if (!claimed.companySent) deliver('companySent','Compagnia',()=>sendAdminEmail(emailParams(b,bookingId,'company',companyEmail,show)));
        if (!claimed.boxOfficeSent) deliver('boxOfficeSent','Botteghino',()=>sendAdminEmail(emailParams(b,bookingId,'boxoffice',boxOfficeEmail,show)));
      } catch(error) {
        failures.push('Destinatari: '+error.message);
      }
    }
    await Promise.all(tasks);
    await jobRef.update({leaseUntil:null,pending:!isComplete(result),lastError:failures.join('; ').slice(0,300)||null});
  }catch(error){
    await jobRef.update({leaseUntil:null,lastError:String(error.message).slice(0,300)});
    console.error('Email da ritentare',bookingId); // No PII in logs.
  }
}
module.exports={deliverEmail};
