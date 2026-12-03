'use strict';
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
    else if(/^L-PMR[1-3]$/.test(id)){row='L';number=Number(id.slice(-1));type='Posto accessibile';}
    else if(/^[A-Z]\d+$/.test(id)){row=id[0];number=Number(id.slice(1));}
    else if(/^(?:[1-9]|[1-6]\d|70)$/.test(id)){number=Number(id);row=Math.ceil(number/10);}
    else {groups.set('unknown-'+id,{label:'Posto',numbers:[id]});continue;}
    const key=`${row}-${type}`;
    if(!groups.has(key))groups.set(key,{row,type,numbers:[]});
    groups.get(key).numbers.push(number);
  }
  return [...groups.values()].map(g=>g.label?`${g.label} ${g.numbers.join(', ')}`:`Fila ${g.row} · ${g.numbers.length===1?g.type:g.type==='Sedia'?'Sedie':g.type==='Posto accessibile'?'Posti accessibili':'Poltrone'} ${g.numbers.sort((a,b)=>a-b).join(', ')}`).join('\n');
}
module.exports={formatEmailDate,describeSeats};
