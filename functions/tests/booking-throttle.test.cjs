const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bookingThrottle}=require('../booking-throttle.cjs');
const customer={email:'Test@example.org',phone:'+39 000-000-0000'};
test('booking rate controls allow safe retries and expire without a database',()=>{
  let t=100;
  const allow=bookingThrottle({now:()=>t,limit:2});
  assert.equal(allow(customer,'a','show'),true);
  assert.equal(allow(customer,'b','show'),true);
  assert.equal(allow(customer,'a','show'),true);
  assert.equal(allow({...customer,email:'test@EXAMPLE.ORG',phone:'11111111'},'c','show'),false);
  assert.equal(allow({...customer,email:'other@example.org',phone:'390000000000'},'c','show'),false);
  assert.equal(allow({email:'other@example.org',phone:'11111111'},'c','show'),true);
  assert.equal(allow(customer,'c','second-show'),true);
  t+=60000;
  assert.equal(allow(customer,'c','show'),true);
});
test('incomplete phone numbers never group unrelated customers',()=>{
  const allow=bookingThrottle({limit:1});
  assert.equal(allow({...customer,phone:'000'},'1','show'),true);
  assert.equal(allow({email:'a@example.org',phone:'000'},'2','show'),true);
});
test('repeating the same request is bounded even when the booking id stays the same',()=>{
  const allow=bookingThrottle({limit:1});
  for(let n=0;n<5;n++)assert.equal(allow(customer,'retry','date'),true);
  assert.equal(allow(customer,'retry','date'),false);
});
