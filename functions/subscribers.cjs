'use strict';
const {createHash}=require('node:crypto');
const M=require('./model.cjs');
const {officeShow,spectatorRecord}=require('./box-office.cjs');
const {isDeepStrictEqual}=require('node:util');
const titleKey=value=>String(value).normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('it');
const dateParts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
function series(show){
  const date=dateParts.format(M.millis(show.data));
  const season=Number(date.slice(0,4))-(Number(date.slice(5,7))<9?1:0);
  return JSON.stringify([titleKey(show.titolo),season]);
}
function membershipService(db,store,FieldValue){
  const members=db.collection('subscribers');
  const memberRef=id=>members.doc(M.id(id));
  function bookingRef(id,showId){
    const key=createHash('sha256').update(JSON.stringify([id,showId])).digest('hex');
    return db.collection('prenotazioni').doc('abb_'+key);
  }
  async function save({id,firstName,lastName,preferredSeat,active,phone,email,editing}){
    const ref=memberRef(id);
    if(![firstName,lastName].every(s=>typeof s==='string'&&s.trim()&&s.length<=100)||typeof active!=='boolean')M.fail('Inserisci nome e cognome validi');
    if(preferredSeat)M.seatsForShow({seatMapKey:M.officialLayoutId},[preferredSeat]);
    const contacts={};
    for(const [key,value,max] of [['phone',phone,40],['email',email,254]]){
      if(value===undefined)continue;
      if(typeof value!=='string'||value.trim().length>max)M.fail('Recapito non valido');
      contacts[key]=value.trim();
    }
    if(contacts.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contacts.email))M.fail('Controlla l’indirizzo email');
    await db.runTransaction(async tx=>{
      const old=(await tx.get(ref)).data();
      if(editing&&!old)M.fail('La scheda è già stata rimossa.');
      const details={firstName:firstName.trim(),lastName:lastName.trim(),...contacts};
      if(old && Object.keys(details).some(key=>details[key]!==old[key])){
        const showIds=Object.keys(old.assignments||{});
        const nameChanged=details.firstName!==old.firstName || details.lastName!==old.lastName;
        const refs=showIds.map(showId=>bookingRef(id,showId));
        const rows=nameChanged && refs.length ? await tx.getAll(...refs) : [];
        for(const [index,booking] of refs.entries()) {
          tx.update(booking,details);
          if(nameChanged && rows[index].exists) {
            tx.set(officeShow(db,showIds[index]).collection('spectators').doc(booking.id),
              spectatorRecord({...rows[index].data(),...details}));
          }
        }
      }
      tx.set(ref,{...details,preferredSeat:preferredSeat||'',active},{merge:true});
    });
    return {id};
  }
  function reserve(room,id,showId,seat,m,assignments){
    const show=room.show;
    const ref=bookingRef(id,showId);
    M.assign(room.claims,[seat],{type:'booking',id:ref.id,online:false,subscriber:true});
    room.set(ref,{showId,seatMapKey:M.officialLayoutId,showTitle:show.titolo,showDateTime:show.data,subscriberId:id,source:'subscription',paymentMethod:'subscription',status:'manual_paid',pagato:true,accredito:false,amountTotal:0,prenotatoDa:'Abbonamento',firstName:m.firstName,lastName:m.lastName,phone:m.phone||'',email:m.email||'',seats:[seat],posto:seat,createdAt:FieldValue.serverTimestamp()});
    assignments[showId]={series:series(show),seat,title:show.titolo,dateMs:M.millis(show.data)};
  }
  async function seedSingle(tx,room,showId){
    const show=room.show;
    if(M.millis(show.data)<Date.now())M.fail('Data già trascorsa');
    const roster=await tx.get(members.where('active','==',true));
    for(const doc of roster.docs){
      const m=doc.data();
      if(!m.preferredSeat)continue;
      const assignments={...m.assignments};
      if(Object.values(assignments).some(entry=>entry.series===series(show)))M.fail('Alcuni abbonati hanno già una replica. Salva senza assegnazione automatica e scegli i posti in Abbonati.');
      M.seatsForShow(show,[m.preferredSeat]);
      if(room.claims[m.preferredSeat])M.fail('Posto abituale '+m.preferredSeat+' richiesto più volte. Correggi le schede abbonati prima di salvare.');
      reserve(room,doc.id,showId,m.preferredSeat,m,assignments);
      room.set(doc.ref,{assignments},{merge:true});
    }
  }
  async function assign({id,showId,seat,previousShowId='',previousSeat='',release=false}){
    const member=memberRef(id);
    M.id(showId);
    return db.runTransaction(async tx=>{
      const m=(await tx.get(member)).data();
      if(!m)M.fail('Abbonato non trovato');
      const target=await store.prepare(tx,showId,[]);
      const room=target.context, show=room.show;
      M.assertCurrentLayout(show,M.officialLayoutId);
      if(M.millis(show.data)<Date.now())M.fail('Data già trascorsa');
      const assignments={...m.assignments};
      const group=series(show);
      const prior=assignments[showId]?showId:Object.keys(assignments).find(k=>assignments[k].series===group);
      if(!release && prior===showId && assignments[prior].seat===seat)return {ok:true};
      if((prior||'')!==previousShowId||(prior&&assignments[prior].seat!==previousSeat))M.fail('Assegnazione cambiata. Controlla la replica e il posto aggiornati.');
      if(release && prior!==showId)M.fail('Nessun posto da liberare su questa data');
      if(!release){
        if(m.active===false)M.fail('Abbonato sospeso');
        M.seatsForShow(show,[seat]);
      }
      const from=prior && prior!==showId?await store.prepare(tx,prior,[]):target;
      if(prior){
        const oldRef=bookingRef(id,prior),old=(await tx.get(oldRef)).data();
        if(!old || old.subscriberId!==id || from.context.claims[previousSeat]?.id!==oldRef.id)M.fail('Prenotazione da verificare');
        if(old.ticketCollectedSeats?.[previousSeat])M.fail('Il biglietto risulta già ritirato.');
        if(prior!==showId && M.millis(from.context.show.data)<Date.now())M.fail('La replica originale è già trascorsa.');
        if(prior!==showId && series(from.context.show)!==group)M.fail('Le date appartengono a spettacoli diversi.');
        M.release(from.context.claims,'booking',oldRef.id);
        from.context.delete(oldRef);
        delete assignments[prior];
      }
      if(!release){
        reserve(room,id,showId,seat,m,assignments);
      }
      tx.update(member,{assignments});
      if(from!==target)from.commit();
      target.commit();
      return {ok:true};
    });
  }
  // One transaction per group. Existing bookings and other replicas are never moved.
  async function assignBatch({showId,batch,expectedSeries,expectedDateMs}){
    if(!Array.isArray(batch)||!batch.length||batch.length>100)M.fail('Gruppo di abbonati non valido.');
    const refs=batch.map(row=>memberRef(row.id));
    if(new Set(refs.map(ref=>ref.id)).size!==refs.length)M.fail('Abbonato duplicato.');
    return store.mutate(showId,refs,room=>{
      const show=room.show,group=series(show);
      M.assertCurrentLayout(show,M.officialLayoutId);
      if(M.millis(show.data)<=Date.now())M.fail('Data già trascorsa.');
      if(group!==expectedSeries||M.millis(show.data)!==expectedDateMs)M.fail('Spettacolo modificato. Controlla la data e riprova.');
      M.seatsForShow(show,batch.map(row=>row.seat));
      let added=0,existing=0;
      const skipped=[];
      for(const [index,{id,seat,preferredSeat}] of batch.entries()){
        const member=room.docs[index];
        const skip=reason=>skipped.push({id,reason});
        if(!member?.active){skip('Scheda sospesa o rimossa');continue;}
        const assignments={...member.assignments};
        if(assignments[showId]||Object.values(assignments).some(a=>a.series===group)){
          existing++;
          continue;
        }
        if((member.preferredSeat||'')!==preferredSeat){skip('Posto abituale modificato');continue;}
        if(room.claims[seat]){skip('Posto non disponibile');continue;}
        reserve(room,id,showId,seat,member,assignments);
        room.set(refs[index],{assignments},{merge:true});
        added++;
      }
      return {added,existing,skipped};
    });
  }
  async function remove({id,expectedSeats}){
    const ref=memberRef(id);
    return db.runTransaction(async tx=>{
      const member=(await tx.get(ref)).data();
      if(!member)return {released:0};
      const rooms=[],current={};
      const now=Date.now();
      for(const [showId,entry] of Object.entries(member.assignments||{})){
        const show=(await tx.get(db.collection('spettacoli').doc(showId))).data();
        if(!show)M.fail('Verifica lo spettacolo associato alla scheda.');
        if(M.millis(show.data)<now)continue;
        current[showId]=entry.seat;
        const booking=bookingRef(id,showId);
        const room=await store.prepare(tx,showId,[booking]);
        const data=room.context.docs[0],claim=room.context.claims[entry.seat];
        if(data?.subscriberId!==id||claim?.id!==booking.id)M.fail('Assegnazione cambiata. Riapri la scheda.');
        if(data.ticketCollectedSeats?.[entry.seat])M.fail('Biglietto già ritirato per '+show.titolo+'.');
        M.release(room.context.claims,'booking',booking.id);
        room.context.delete(booking);
        rooms.push(room);
      }
      if(!isDeepStrictEqual(current,expectedSeats))M.fail('I posti assegnati sono cambiati. Riapri la conferma per vedere quelli aggiornati.');
      for(const room of rooms)room.commit();
      tx.delete(ref);
      return {released:rooms.length};
    });
  }
  return {save,assign,assignBatch,seedSingle,remove};
}
module.exports={membershipService,series};
