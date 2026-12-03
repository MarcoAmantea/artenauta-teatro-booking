import test from 'node:test';
import assert from 'node:assert/strict';
import {compareSeatEntries,upcomingShows,spectatorDatabase} from './spectatorDocuments.js';
test('Italian surnames first, first names next, numeric seats last',()=>{
 const entries=[{booking:{lastName:'Zeno'},seat:'1'},{booking:{cognome:'Àlba',nome:'Zoe'},seat:'1'},{booking:{lastName:'alba',firstName:'Anna'},seat:'10'},{booking:{lastName:'Alba',firstName:'Anna'},seat:'2'}];
 assert.deepEqual(entries.sort(compareSeatEntries).map(e=>e.seat),['2','10','1','1']);
});
test('Historical bookings included, duplicates counted once and unpaid attempts excluded',()=>{
 const b={id:'one',lastName:'Rossi',firstName:'Ada',email:'a@example.com',status:'paid'};
 const people=spectatorDatabase([b,{...b,id:'two'},{...b,id:'pending',status:'pending'}],[{id:'one',booking:b},{id:'old',booking:{lastName:'Verdi',firstName:'Pino',status:'manual_paid'}}]);
 assert.equal(people.length,2);assert.equal(people[0].bookings,2);assert.equal(people[1].lastName,'Verdi');
});
test('Past and malformed dates are not selectable; Timestamp supported',()=>{
 assert.deepEqual(upcomingShows([{id:'past',data:'2020-01-01'},{id:'future',data:{seconds:4102444800}},{id:'bad',data:'invalid'}],Date.parse('2026-11-09')).map(s=>s.id),['future']);
});
