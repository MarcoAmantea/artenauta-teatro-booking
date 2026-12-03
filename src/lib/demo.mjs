const future = days => new Date(Date.now()+days*86400000).toISOString();
const shows = [
  {id:'prova-1',titolo:'Storie di scena',data:future(5),seatMapKey:'diana-official',prezzoBase:1500,riduzioniAttive:true,prezzoRidotto:1300,integrazioneRidotti:true,modalitaCassa:'conferma',attivo:true,descrizione:'Uno spettacolo di esempio per esplorare il cartellone e la scelta dei posti.'},
  {id:'prova-2',titolo:'Storie di scena',data:future(6),seatMapKey:'diana-official',prezzoBase:1500,riduzioniAttive:true,prezzoRidotto:1300,modalitaCassa:'solo-online',attivo:true},
  {id:'prova-3',titolo:'La stanza delle voci',data:future(13),seatMapKey:'diana-official',prezzoBase:2500,attivo:true,eventoSpeciale:true},
];
export function demoRows(table,{id,ids}={}){
  if(table==='spettacoli')return shows.filter(s=>id?s.id===id:ids?ids.includes(s.id):true);
  if(table==='showAvailability')return (id?[id]:ids||shows.map(s=>s.id)).map(value=>({id:value,showId:value,reservedSeats:['C8','C9','D7'],lockedSeats:['D8'],blockedSeats:[],onlineBookingRemaining:null}));
  return [];
}
