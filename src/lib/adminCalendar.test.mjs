import test from 'node:test';
import assert from 'node:assert/strict';
import {adminCalendar,needsPaymentCheck} from './adminCalendar.js';

test('Diana stays operational after start until Italian midnight, including DST changes',()=>{
  for(const [date,midnight] of [['2026-03-29','22'],['2026-10-25','23'],['2026-12-30','23']]){
    const show={data:date+'T18:00Z'};
    const shows=[{data:'invalid'},show,{data:{seconds:1}}];
    const end=Date.parse(date+'T'+midnight+':00Z');
    for(const now of [Date.parse(show.data)-1,Date.parse(show.data),end-1]){
      assert.deepEqual(adminCalendar(shows,now).current,[show]);
    }
    assert.deepEqual(adminCalendar(shows,end).current,[]);
    assert.deepEqual(adminCalendar(shows,end).archive,[show,shows[2]]);
  }
});

test('pickup alerts concern unpaid seats only, excluding subscribers and credits',()=>{
  const booking={displayStatus:'manual_unpaid',ticketCollectedSeats:{B1:true}};
  assert.ok(needsPaymentCheck({booking,seat:'B1'}));
  assert.ok(!needsPaymentCheck({booking,seat:'B3'}));
  for(const diff of [{subscriberId:'sub'},{displayAccredito:true},{displayStatus:'paid'},{displayStatus:'manual_paid'}]){
    assert.ok(!needsPaymentCheck({booking:{...booking,...diff},seat:'B1'}));
  }
});
