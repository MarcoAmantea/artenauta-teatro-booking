'use strict';
const {millis}=require('./model.cjs');
const fields=['titolo','data','attivo','prenotazioniChiuse','seatMapKey','regista','eventoSpeciale',
  'luogo','modalitaCassa','prezzoBase','prezzoRidotto','riduzioniAttive','tariffeRidotte','integrazioneRidotti'];
const unavailable=data=>data?.onlineBookingClosed===true || data?.onlineBookingRemaining===0;

function entry(doc,availability){
  const show=doc.data();
  const date=millis(show?.data);
  if(!show?.titolo || show.attivo===false || !Number.isFinite(date))return null;
  const row=Object.fromEntries(fields.map(key=>[key,show[key]]));
  row.data=new Date(date).toISOString();
  row.id=doc.id;
  row.version=doc.updateTime.seconds+'.'+doc.updateTime.nanoseconds;
  row.limitReached=unavailable(availability);
  return row;
}

// Only public show metadata goes in this document. Keep posters and descriptions
// on the source show, and fetch them only when someone opens a programme.
async function publish(db,id){
  const calendar=db.collection('sitePublic').doc('calendar');
  return db.runTransaction(async tx=>{
    const snapshot=await tx.get(calendar);
    const previous=snapshot.data();
    if(!id && previous)return;
    let rows;
    if(!previous || previous.overflow){
      const [shows,availability]=await Promise.all([
        tx.get(db.collection('spettacoli').select(...fields)),
        tx.get(db.collection('showAvailability').select('onlineBookingClosed','onlineBookingRemaining'))
      ]);
      const states=new Map(availability.docs.map(doc=>[doc.id,doc.data()]));
      rows=shows.docs.map(doc=>entry(doc,states.get(doc.id))).filter(Boolean);
    }else{
      // Re-read the current state so retried or out-of-order events are safe.
      const [show,availability]=await tx.getAll(db.collection('spettacoli').doc(id),
        db.collection('showAvailability').doc(id),{fieldMask:[...fields,'onlineBookingClosed','onlineBookingRemaining']});
      rows=JSON.parse(previous.payload).filter(row=>row.id!==id);
      const updated=entry(show,availability.data());
      if(updated)rows.push(updated);
    }
    rows.sort((a,b)=>a.data.localeCompare(b.data)||a.id.localeCompare(b.id));
    const payload=JSON.stringify(rows);
    if(payload===previous?.payload)return;
    // Fall back to the original per-show queries rather than publish a partial season.
    if(Buffer.byteLength(payload)>900000){
      tx.set(calendar,{overflow:true,revision:Date.now()});
    }else{
      tx.set(calendar,{payload});
    }
  });
}

module.exports={publish,unavailable};
