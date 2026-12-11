import {titleKey,showTime} from './programme.mjs';
import {isAuditorium} from './venues.mjs';
export const sharedReplicaFields=['titolo','prezzoBase','riduzioniAttive','prezzoRidotto','tariffeRidotte','integrazioneRidotti','modalitaCassa','descrizione','regista','attori','locandinaUrl','attivo','onlineBookingLimit','prenotazioniChiuse','eventoSpeciale'];
export function futureReplicas(shows,source,now=Date.now()){
 return shows.filter(s=>s.id!==source.id&&titleKey(s)===titleKey(source)&&isAuditorium(s)===isAuditorium(source)&&showTime(s.data)>now);
}
export function changedReplicaFields(data,initial){
 const changed=sharedReplicaFields.filter(key=>JSON.stringify(data[key])!==JSON.stringify(initial[key]));
 const tariffFields=['prezzoBase','riduzioniAttive','prezzoRidotto','tariffeRidotte','integrazioneRidotti'];
 if(changed.some(key=>tariffFields.includes(key))){
  for(const key of tariffFields) if(Object.hasOwn(data,key)&&!changed.includes(key))changed.push(key);
 }
 return Object.fromEntries(changed.map(key=>[key,data[key]]));
}
