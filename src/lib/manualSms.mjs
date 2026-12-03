
const zone='Europe/Rome';
function formatEmailDate(value) {
  if(value===null || value===undefined || value==='')return 'Data da verificare con il teatro';
  const raw=typeof value==='string'?value.trim().replace(/^\*\*|\*\*$/g,''):value;
  // Already-formatted legacy labels have no UTC offset to convert.
  if(typeof raw==='string' && !/^\d{4}-\d{2}-\d{2}T/.test(raw))return raw;
  const d=raw?.toDate?.() || (typeof raw==='object' && Number.isFinite(raw.seconds)?new Date(raw.seconds*1000):new Date(raw));
  if(!Number.isFinite(d.getTime()))return 'Data da verificare con il teatro';
  const day=new Intl.DateTimeFormat('it-IT',{timeZone:zone,weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(d);
  const hour=new Intl.DateTimeFormat('it-IT',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d);
  return `${day} alle ${hour}`;
}
const chairRows={1:2,2:3,3:4,4:5,5:2,6:3,7:4,8:5,9:6,10:7,11:7};
function describeSeats(seats=[]) {
  const groups=new Map();
  for(const raw of seats){
    const id=String(raw);let row,number,type='Poltrona';
    if(/^S-(?:[1-9]|10|11)$/.test(id)){number=Number(id.slice(2));row=chairRows[number];type='Sedia';}
    else if(/^[A-S]\d+$/.test(id)){row=id[0];number=Number(id.slice(1));}
    else if(/^(?:[1-9]|[1-6]\d|70)$/.test(id)){number=Number(id);row=Math.ceil(number/10);}
    else {groups.set('unknown-'+id,{label:'Posto',numbers:[id]});continue;}
    const key=`${row}-${type}`;
    if(!groups.has(key))groups.set(key,{row,type,numbers:[]});
    groups.get(key).numbers.push(number);
  }
  return [...groups.values()].map(g=>g.label?`${g.label} ${g.numbers.join(', ')}`:`Fila ${g.row} · ${g.numbers.length===1?g.type:g.type==='Sedia'?'Sedie':'Poltrone'} ${g.numbers.sort((a,b)=>a-b).join(', ')}`).join('\n');
}


export const DEFAULT_SMS="🎭 ARTENAUTA TEATRO · PRENOTAZIONE CONFERMATA\n\nCiao {nome} {cognome},\nla tua prenotazione è confermata! Ti aspettiamo per vivere insieme l’emozione del teatro.\n\n✨ {spettacolo}\n📅 {data} · Ore {ora}\n🎟️ I tuoi posti:\n{posti}\n\nTi invitiamo ad arrivare 10 minuti prima dell’inizio. Conserva questo messaggio e comunica il tuo nome all’ingresso.\n\nA presto in sala!\nLa Compagnia Artenauta Teatro";
export function phoneNumber(value){let n=String(value||'').trim().replace(/[\s().-]/g,'');if(n.startsWith('00'))n='+'+n.slice(2);if(/^3\d{8,9}$/.test(n))n='+39'+n;return /^\+[1-9]\d{7,14}$/.test(n)?n:'';}
export function smsLink(number,text,ua=''){const n=phoneNumber(number);if(!n)return '';return `sms:${n}${/iPhone|iPad|iPod/.test(ua)?'&':'?'}body=${encodeURIComponent(text)}`;}
export function renderSms(template,b,show){
 const value=show?.data||b.showDateTime;
 const d=value?.toDate?.()||(value&&typeof value==='object'&&Number.isFinite(value.seconds)?new Date(value.seconds*1000):new Date(value||NaN));
 const valid=Number.isFinite(d.getTime());
 const fields={nome:b.displayFirstName||b.firstName||b.nome||'',cognome:b.displayLastName||b.lastName||b.cognome||'',spettacolo:show?.titolo||b.showTitle||b.spettacolo||'Spettacolo',data:valid?new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',day:'numeric',month:'long',year:'numeric'}).format(d):'data da verificare',ora:valid?new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d):'orario da verificare',posti:describeSeats(b.seats||[])};
 return template.replace(/\{(nome|cognome|spettacolo|data|ora|posti)\}/g,(_,key)=>fields[key]);
}
