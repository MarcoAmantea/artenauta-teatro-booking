import {titleKey,showTime} from './programme.mjs';
import {isAuditorium} from './venues.mjs';
export const sharedReplicaFields=['titolo','prezzoBase','descrizione','regista','attori','locandinaUrl','attivo','onlineBookingLimit','prenotazioniChiuse','eventoSpeciale'];
export function futureReplicas(shows,source,now=Date.now()){
 return shows.filter(s=>s.id!==source.id&&titleKey(s)===titleKey(source)&&isAuditorium(s)===isAuditorium(source)&&showTime(s.data)>now);
}
export function changedReplicaFields(data,initial){return Object.fromEntries(sharedReplicaFields.filter(k=>JSON.stringify(data[k])!==JSON.stringify(initial[k])).map(k=>[k,data[k]]));}
