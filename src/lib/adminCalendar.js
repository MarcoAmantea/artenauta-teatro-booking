import {showTime} from './spectatorDocuments.js';

const day = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Europe/Rome', year:'numeric', month:'2-digit', day:'2-digit'
});

export function adminCalendar(shows, now=Date.now()) {
  const today=day.format(now);
  const current=[], archive=[];
  for(const show of shows){
    const start=showTime(show);
    if(!Number.isFinite(start)) continue;
    (day.format(start)<today ? archive : current).push(show);
  }
  current.sort((a,b)=>showTime(a)-showTime(b));
  archive.sort((a,b)=>showTime(b)-showTime(a));
  return {current,archive,now};
}

export function needsPaymentCheck({booking,seat}){
  return !booking.subscriberId && !booking.displayAccredito &&
    booking.displayStatus==='manual_unpaid' && booking.ticketCollectedSeats?.[seat]===true;
}
