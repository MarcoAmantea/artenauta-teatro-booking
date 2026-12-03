const {test}=require('node:test');
const assert=require('node:assert/strict');
const M=require('../model.cjs'),layout=require('../auditorium-layout.json');
const seats=layout.map.flat().filter(Boolean);
const show={titolo:'Prova Diana',data:'2099-01-01',prezzoBase:1200};
test('Diana layout has unique seats and documented aisles',()=>{
 assert.equal(seats.length,layout.capacity);
 assert.equal(new Set(seats).size,layout.capacity);
 assert.deepEqual(M.seatsForShow(show,seats),[...seats].sort());
 for(const row of layout.map){assert.equal(row[6],null);assert.equal(row[15],null);}
 for(const bad of ['1','A21','Q1'])assert.throws(()=>M.seatsForShow(show,[bad]),/validi/);
});
test('blocked seats stay physically reserved without consuming quota',()=>{
 const claims={};M.assign(claims,['A1'],{type:'blocked',id:'A1'});
 const a=M.availability('diana',{...show,onlineBookingLimit:3},claims);
 assert.deepEqual(a.blockedSeats,['A1']);assert.deepEqual(a.reservedSeats,['A1']);assert.equal(a.onlineBookingRemaining,3);
 assert.throws(()=>M.assign(claims,['A1'],{type:'booking',id:'booking'}),/disponibile/);
 M.release(claims,'blocked','A1');assert.deepEqual(M.availability('diana',show,claims).reservedSeats,[]);
});
test('recommendations never bridge physical aisles',async()=>{
 const {chooseBestSeats}=await import('../../src/lib/bestSeats.mjs');
 assert.ok(chooseBestSeats(layout.map,3).seats.every(s=>s.startsWith('C')));
 assert.equal(chooseBestSeats(layout.map,2,new Set(seats.filter(s=>!['A6','A7'].includes(s)))).adjacent,false);
});

test('official Diana chart matches the 21 rows, odd/even blocks, zero seats and accessibility marks',()=>{
  const official=require('../diana-official-layout.json');
  assert.equal(official.rowLabels.join(''),'ABCDEFGHILMNOPQRSTUVZ');
  const expected=[16,16,18,20,20,20,20,21,21,21,22,20,21,22,23,22,22,20,21,19,16];
  assert.deepEqual(official.map.map(row=>row.filter(Boolean).length),expected);
  const all=official.map.flat().filter(Boolean), paidShow={seatMapKey:official.id};
  assert.equal(new Set(all).size,421);
  assert.deepEqual(all.filter(id=>/0$/.test(id)&&id.length===2),['A0','H0','I0','M0']);
  assert.deepEqual(official.map[9].filter(Boolean).slice(0,3),['L-PMR1','L-PMR2','L-PMR3']);
  assert.deepEqual(official.map.at(-1).slice(14).filter(Boolean),['Z18','Z16','Z14','Z12','Z10']);
  assert.deepEqual(M.seatsForShow(paidShow,all),[...all].sort());
  assert.throws(()=>M.seatsForShow(paidShow,['J1']),/piantina/);
  assert.throws(()=>M.seatsForShow(show,['Z10']),/piantina/);
  for(const row of official.map){assert.equal(row[13],null);assert.ok(row.slice(0,13).filter(Boolean).filter(id=>!id.includes('PMR')).every(id=>Number(id.slice(1))%2===1));assert.ok(row.slice(14).filter(Boolean).every(id=>Number(id.slice(1))%2===0));}
});
test('best seats on the official map never mix odd and even across the central aisle or assign wheelchair places',async()=>{
  const official=require('../diana-official-layout.json');
  const {chooseBestSeats}=await import('../../src/lib/bestSeats.mjs');
  const top=chooseBestSeats(official.map,6);
  assert.equal(top.adjacent,true);
  assert.ok(top.seats.every(id=>id.startsWith('C')&&Number(id.slice(1))%2===Number(top.seats[0].slice(1))%2));
  const blocked=new Set(official.map.flat().filter(Boolean).filter(id=>!['L-PMR1','L13'].includes(id)));
  assert.deepEqual(chooseBestSeats(official.map,2,blocked).seats,[]);
});
