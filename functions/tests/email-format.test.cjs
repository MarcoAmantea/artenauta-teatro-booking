const {test}=require('node:test'),assert=require('node:assert/strict');
const {formatEmailDate,describeSeats}=require('../email-format.cjs');
const {emailParams}=require('../email-payload.cjs');
test('email dates use Rome time and readable Italian for the reported shows',()=>{
 assert.equal(formatEmailDate('2026-11-15T17:15:00.000Z'),'domenica 15 novembre 2026 alle 18:15');
 assert.equal(formatEmailDate('2026-11-28T19:45:00.000Z'),'sabato 28 novembre 2026 alle 20:45');
 assert.equal(formatEmailDate('2026-07-15T17:15:00.000Z'),'mercoledì 15 luglio 2026 alle 19:15');
 assert.equal(formatEmailDate('2026-11-28T20:45:00+01:00'),'sabato 28 novembre 2026 alle 20:45');
 assert.match(formatEmailDate({seconds:Date.parse('2026-11-28T19:45:00Z')/1000}),/20:45/);
 assert.equal(formatEmailDate(null),'Data da verificare con il teatro');
 assert.equal(formatEmailDate('sabato 28 novembre alle 20:45'),'sabato 28 novembre alle 20:45');
});
test('seat labels include the actual row and distinguish chairs from auditorium S row',()=>{
 assert.equal(describeSeats(['24','25']),'Fila 3 · Poltrone 24, 25');
 assert.equal(describeSeats(['S-1','S-5']),'Fila 2 · Sedie 1, 5');
 assert.equal(describeSeats(['S12','S20']),'Fila S · Poltrone 12, 20');
 assert.equal(describeSeats(['C15','A1']),'Fila C · Poltrona 15\nFila A · Poltrona 1');
});
test('Diana seats are labelled by their actual rows',()=>{
 const room=require('../diana-official-layout.json');
 for(const [index,row] of room.map.entries()) {
  for(const id of row.filter(Boolean)) {
   const type=id.includes('PMR') ? 'Posto accessibile' : 'Poltrona';
   assert.ok(describeSeats([id]).startsWith('Fila '+room.rowLabels[index]+' · '+type+' '));
  }
 }
});
test('both email recipients get local dates, readable seats and dynamic headings',()=>{
 for(const kind of ['customer','admin']){const p=emailParams({showTitle:'ZINGARI',showDateTime:'2026-11-15T17:15:00Z',seats:['24','25'],paymentMethod:'cash'},'id',kind,'test@example.com');assert.match(p.show_date_time,/18:15/);assert.match(p.seats,/Fila 3/);assert.ok(p.email_heading);assert.equal(p.is_attendance_request,false);assert.match(p.email_note,kind==='admin'?/Cassa/:/48 ore/);}
});
