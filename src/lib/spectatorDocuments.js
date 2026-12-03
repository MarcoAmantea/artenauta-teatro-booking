const collator = new Intl.Collator('it', { sensitivity: 'base', numeric: true });
const clean = v => String(v || '').trim().replace(/\s+/g, ' ');
export function spectatorName(b) { return {lastName:clean(b.displayLastName || b.lastName || b.cognome), firstName:clean(b.displayFirstName || b.firstName || b.nome)}; }
export function compareSpectators(a,b) {
 const x=spectatorName(a),y=spectatorName(b);
 return (!x.lastName)-(!y.lastName) || collator.compare(x.lastName,y.lastName) || collator.compare(x.firstName,y.firstName);
}
export function compareSeatEntries(a,b) { return compareSpectators(a.booking,b.booking) || collator.compare(String(a.seat),String(b.seat)); }
export function showTime(show) { const d=show?.data; return !d ? NaN : d.toDate ? d.toDate().getTime() : typeof d.seconds==='number' ? d.seconds*1000 : new Date(d).getTime(); }
export function upcomingShows(shows,now=Date.now()) { return shows.filter(s=>showTime(s)>=now); }
export function spectatorDatabase(bookings,cancellations=[]) {
 const records=new Map(cancellations.filter(r=>r.booking).map(r=>[r.bookingId||r.id,{...r.booking,id:r.bookingId||r.id}]));
 for(const b of bookings) records.set(b.id,b);
 const people=new Map();
 for(const b of records.values()) {
  if(b.status && !['paid','manual_paid','manual_unpaid','confirmed','reserved','cancelled'].includes(b.status)) continue;
  const names=spectatorName(b),email=clean(b.email).toLowerCase(),phone=clean(b.phone||b.telefono);
  if(!names.lastName&&!names.firstName) continue;
  // Never merge unrelated people on their name alone.
  const key=JSON.stringify([names.lastName.toLocaleLowerCase('it'),names.firstName.toLocaleLowerCase('it'),email,phone.replace(/\D/g,'')||(!email?b.id:'')]);
  const person=people.get(key)||{...names,email,phone,bookings:0};person.bookings++;people.set(key,person);
 }
 return [...people.values()].sort(compareSpectators);
}
