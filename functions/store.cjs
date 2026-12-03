'use strict';
const M=require('./model.cjs');
const {isDeepStrictEqual}=require('node:util');
const {officeShow,spectatorRecord}=require('./box-office.cjs');
// The state document serializes ALL changes for one show. It is never public.
// Existing data is indexed lazily once; normal operations never scan bookings.
function makeStore(db,FieldValue) {
  async function prepare(tx,showId,refs,{allowCreate=false}={}) {
    M.id(showId);
    const showRef=db.collection('spettacoli').doc(showId);
    const stateRef=db.collection('seatState').doc(showId);
    const [showSnap,stateSnap,...documents]=await tx.getAll(showRef,stateRef,...refs);
    if(!showSnap.exists && !allowCreate) M.fail('Spettacolo inesistente');
    const show=showSnap.data() || {};
    const oldState=stateSnap.data();
    const claims=structuredClone(oldState?.claims || {});
    if(!oldState && showSnap.exists) {
      const bookings=await tx.get(db.collection('prenotazioni').where('showId','==',showId));
      const locks=await tx.get(db.collection('blocchiPosti').where('showId','==',showId));
      // Fail closed for ambiguous legacy records; don't silently resell seats.
      for(const field of ['showTitle','spettacolo']) {
        if(!show.titolo) continue;
        const legacy=await tx.get(db.collection('prenotazioni').where(field,'==',show.titolo));
        if(legacy.docs.some(doc=>!doc.data().showId)) M.fail('Prenotazioni storiche senza showId: eseguire prima il controllo dati');
      }
      for(const doc of bookings.docs) {
        const b=M.normalizeBooking(doc.data());
        M.assign(claims,b.seats,{type:'booking',id:doc.id,online:b.status==='paid',...(b.subscriberId?{subscriber:true}:{})});
      }
      for(const doc of locks.docs) {
        const lock=doc.data();
        if(['completed','expired','failed'].includes(lock.status)) continue;
        // Ignore seats already confirmed for this exact legacy session.
        const remaining=(lock.seats || []).map(String).filter(seat=>!claims[seat] || claims[seat].id!==lock.sessionId);
        if(remaining.length) M.assign(claims,remaining,{type:'lock',id:doc.id});
      }
    }
    const writes=[];
    const prior = new Map(documents.map(doc => [doc.ref.path,doc.data()]));
    const mirror = ref => officeShow(db,showId).collection('spectators').doc(ref.id);
    const context={show,showExists:showSnap.exists,claims,docs:documents.map(d=>d.exists?d.data():null),
      set:(ref,data,options)=>writes.push(()=>{
        if (options) tx.set(ref,data,options);
        else tx.set(ref,data);
        if (ref.parent.path !== 'prenotazioni') return;
        const previous = prior.get(ref.path);
        const record = spectatorRecord(options?.merge ? {...previous,...data} : data);
        if (!previous || !isDeepStrictEqual(record,spectatorRecord(previous))) tx.set(mirror(ref),record);
      }),
      delete:ref=>writes.push(()=>{
        tx.delete(ref);
        if (ref.parent.path === 'prenotazioni') tx.delete(mirror(ref));
      }),
      updateShow:patch=>{Object.assign(show,patch);writes.push(()=>tx.set(showRef,patch,{merge:true}));}};
    function commit(){
      const payload=M.availability(showId,show,claims);
      if(!oldState || !isDeepStrictEqual(claims,oldState.claims) || !isDeepStrictEqual(payload,oldState.availability)) {
        tx.set(stateRef,{version:1,claims,availability:payload});
        if(!oldState || !isDeepStrictEqual(payload,oldState.availability)) {
          tx.set(db.collection('showAvailability').doc(showId),{...payload,updatedAt:FieldValue.serverTimestamp()});
        }
      }
      for(const write of writes) write();
    }
    return {context,commit};
  }
  async function mutate(showId,refs,operation,options) {
    return db.runTransaction(async tx=>{
      const room=await prepare(tx,showId,refs,options);
      const result=await operation(room.context,tx);
      room.commit();
      return result;
    });
  }
  return {mutate,prepare};
}
module.exports={makeStore};

