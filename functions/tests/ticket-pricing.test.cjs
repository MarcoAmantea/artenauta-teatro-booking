const {test}=require('node:test'),assert=require('node:assert/strict');
const {ticketPrice}=require('../ticket-pricing.cjs');
test('Diana uses the advertised base at the box office and adds 50 cents per online seat',()=>{
  assert.deepEqual(ticketPrice(1200,1,'cash'),{amountTotal:1200,originalUnitPriceCents:1200,onlineFeePerSeatCents:0});
  assert.deepEqual(ticketPrice(1200,1,'online'),{amountTotal:1250,originalUnitPriceCents:1200,onlineFeePerSeatCents:50});
  assert.equal(ticketPrice(1200,3,'cash').amountTotal,3600);
  assert.equal(ticketPrice(1200,3,'online').amountTotal,3750);
  assert.equal(ticketPrice(30,1,'cash').amountTotal,30);
  assert.throws(()=>ticketPrice(1200,0,'online'));
  assert.throws(()=>ticketPrice(12.5,1,'cash'));
});
