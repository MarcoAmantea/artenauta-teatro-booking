'use strict';
const crypto=require('node:crypto');
const officialLayout=require('./diana-official-layout.json');
const officialSeats=new Set(officialLayout.map.flat().filter(Boolean));
const legacySeat=seat=>/^[A-L](?:[1-9]|1\d|20)$/.test(seat);
const layoutId=show=>show?.seatMapKey===officialLayout.id?officialLayout.id:'legacy';
const isAuditorium=show=>Boolean(show);
function seatsForShow(show,value) {
 const normalized=seats(value);
 const allowed=layoutId(show)===officialLayout.id?seat=>officialSeats.has(seat):legacySeat;
 if(normalized.some(seat=>!allowed(seat)))fail('Posti non validi per la piantina di questo spettacolo');
 return normalized;
}
function assertLayoutCompatible(show,claims) {
 if(Object.keys(claims).length)seatsForShow(show,Object.keys(claims));
}
function assertCurrentLayout(show,clientLayout) {
 if(layoutId(show)!==officialLayout.id)fail('Attiva la piantina ufficiale prima di accettare nuove prenotazioni per questa data.');
 if(clientLayout!==officialLayout.id)fail('La piantina è cambiata. Ricarica la pagina e scegli nuovamente i posti.');
}
const statuses=new Set(['paid','manual_paid','manual_unpaid']);
function fail(message) {throw new Error(message);}
function id(value) {
  if(typeof value!=='string' || !/^[A-Za-z0-9_-]{1,200}$/.test(value)) fail('Identificativo non valido');
  return value;
}
function seats(value) {
  if(!Array.isArray(value) || !value.length || value.length>officialLayout.capacity) fail('Seleziona da 1 a '+officialLayout.capacity+' posti');
  const result=value.map(String).sort();
  if(new Set(result).size!==result.length || result.some(s=>!officialSeats.has(s)&&!legacySeat(s))) fail('Posti non validi o duplicati');
  return result;
}
const millis=value=>value?.toMillis?.() ?? (value?new Date(value).getTime():NaN);
function limit(value) {
  if(value===null || value===undefined || value==='') return null;
  const n=Number(value);if(!Number.isInteger(n) || n<0) fail('Limite online non valido');return n;
}
function normalizeBooking(data) {
  const status=data.status || (data.pagato===true?'manual_paid':'manual_unpaid');
  if(!statuses.has(status)) fail('Stato prenotazione non valido');
  return {...data,status,seats:seats(data.seats || (data.posto?[data.posto]:[]))};
}
function release(claims,type,idValue) {
  for(const [seat,claim] of Object.entries(claims)) if(claim.type===type && claim.id===idValue) delete claims[seat];
}
function assign(claims,requested,claim) {
  const normalized=seats(requested);
  for(const seat of normalized) if(claims[seat]) fail(`Posto ${seat} non più disponibile`);
  for(const seat of normalized) claims[seat]={...claim};
}
function availability(showId,show,claims) {
  const reservedSeats=[],lockedSeats=[],blockedSeats=[],subscriberSeats=[];let onlinePaidBookingsCount=0;
  for(const seat of Object.keys(claims).sort()) {
    const claim=claims[seat];
    if(claim.type==='lock') lockedSeats.push(seat);
    else {reservedSeats.push(seat);if(claim.subscriber)subscriberSeats.push(seat);if(claim.type==='blocked')blockedSeats.push(seat);if(claim.online)onlinePaidBookingsCount++;}
  }
  const onlineBookingLimit=limit(show.onlineBookingLimit);
  const onlineBookingRemaining=onlineBookingLimit===null?null:Math.max(0,onlineBookingLimit-onlinePaidBookingsCount-lockedSeats.length);
  return {showId,reservedSeats,lockedSeats,blockedSeats,subscriberSeats,onlineBookingLimit,onlineBookingRemaining,onlinePaidBookingsCount,
    onlineBookingClosed:show.prenotazioniChiuse===true || onlineBookingRemaining===0};
}
function validateCustomer(input={}) {
  const result={};
  for(const name of ['firstName','lastName','email','phone']) {
    if(typeof input[name]!=='string' || !input[name].trim() || input[name].length>200) fail('Dati spettatore non validi');
    result[name]=input[name].trim();
  }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) fail('Email non valida');
  return result;
}
function reservationAllowed(show,now=Date.now()) {
  if(show.attivo===false || show.prenotazioniChiuse===true || !Number.isFinite(millis(show.data)) || millis(show.data)<=now) fail('Prenotazioni chiuse');
  if(!Number.isInteger(show.prezzoBase) || show.prezzoBase<=0) fail('Prezzo non valido');
}
function checkoutAllowed(show,claims,requested,now=Date.now()) {
  reservationAllowed(show,now);
  seatsForShow(show,requested);
  assertLayoutCompatible(show,claims);
  const remaining=availability('',show,claims).onlineBookingRemaining;
  if(remaining!==null && requested.length>remaining) fail('Limite vendite online raggiunto');
}
function fingerprint(showId,requested,customer,choices={}) {
  const payload=[showId,seats(requested),customer];
  if(Object.keys(choices).length)payload.push(choices);
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
module.exports={layoutId,officialLayoutId:officialLayout.id,assertCurrentLayout,isAuditorium,seatsForShow,assertLayoutCompatible,id,seats,millis,limit,statuses,normalizeBooking,release,assign,availability,validateCustomer,reservationAllowed,checkoutAllowed,fingerprint,fail};
