const {test}=require('node:test'),assert=require('node:assert/strict');
const {ticketPrice, normalizeChoices, priceSeats, priceSubset, ticketGroups}=require('../ticket-pricing.cjs');
test('Diana uses the advertised base at the box office and adds 50 cents per online seat',()=>{
  assert.deepEqual(ticketPrice(1200,1,'cash'),{amountTotal:1200,originalUnitPriceCents:1200,onlineFeePerSeatCents:0});
  assert.deepEqual(ticketPrice(1200,1,'online'),{amountTotal:1250,originalUnitPriceCents:1200,onlineFeePerSeatCents:50});
  assert.equal(ticketPrice(1200,3,'cash').amountTotal,3600);
  assert.equal(ticketPrice(1200,3,'online').amountTotal,3750);
  assert.equal(ticketPrice(30,1,'cash').amountTotal,30);
  assert.throws(()=>ticketPrice(1200,0,'online'));
  assert.throws(()=>ticketPrice(12.5,1,'cash'));
});

test('custom eligibility uses the configured price and preserves each seat’s conditions',()=>{
  const student='reduced-64bd7fe9-b83c-4c72-9731-c69cd08f9276';
  const junior={id:'under25',label:'Under 18',requirement:'Fino a 17 anni, con documento',priceCents:1000};
  const courses={id:student,label:'Allievi',requirement:'Tessera del corso in corso di validità',priceCents:800};
  const show={prezzoBase:1500,riduzioniAttive:true,integrazioneRidotti:true,tariffeRidotte:[junior,courses]};
  const seats=['A1','A2','A3'];
  const choices=normalizeChoices(seats,{A2:'under25',A3:student});
  const online=priceSeats(show,seats,choices,'online',{expectedTopUp:700});
  assert.equal(online.amountTotal,3450);
  assert.equal(priceSeats(show,seats,choices,'cash',{expectedTopUp:700}).amountTotal,3300);
  assert.equal(online.seatPrices.A2.topUpCents,500);
  assert.equal(online.seatPrices.A3.topUpCents,700);
  assert.equal(online.seatPrices.A3.requirement,courses.requirement);
  assert.deepEqual(ticketGroups(priceSubset(online,['A3']).seatPrices),[{label:'Allievi',amountCents:850,seats:['A3']}]);
  assert.throws(()=>priceSeats(show,seats,choices,'cash',{expectedTopUp:500}),/condizioni/);
  assert.throws(()=>priceSeats({...show,tariffeRidotte:[junior]},seats,choices,'online'),/non è più disponibile/);
  assert.throws(()=>priceSeats({...show,tariffeRidotte:[junior,{...courses,label:'under 18'}]},seats,choices,'online'),/nome distinto/);
});
