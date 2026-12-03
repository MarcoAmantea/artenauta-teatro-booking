const {test}=require('node:test');
const assert=require('node:assert/strict');
const M=require('../model.cjs');
const show={data:'2099-01-01T20:00:00Z',prezzoBase:1200,onlineBookingLimit:null};
test('validates the configured Diana seat map and rejects duplicates and unknown seats',()=>{
 const layout=require('../diana-official-layout.json');
 assert.equal(M.seatsForShow({...show,seatMapKey:layout.id},layout.map.flat().filter(Boolean)).length,layout.capacity);
 for(const input of [[],['A1','A1'],['A21'],['Q1'],['__proto__']])assert.throws(()=>M.seatsForShow(show,input));
});
test('null online limit remains unlimited; zero closes sales',()=>{
  assert.equal(M.availability('a',show,{}).onlineBookingRemaining,null);
  assert.equal(M.availability('a',{...show,onlineBookingLimit:0},{}).onlineBookingClosed,true);
  assert.throws(()=>M.checkoutAllowed({...show,onlineBookingLimit:0},{},['A1']),/Limite/);
});
test('pending checkouts and paid online seats both consume the limit',()=>{
  const claims={'A1':{type:'booking',id:'b',online:true},'A2':{type:'lock',id:'l'}};
  assert.equal(M.availability('a',{...show,onlineBookingLimit:2},claims).onlineBookingRemaining,0);
  assert.throws(()=>M.checkoutAllowed({...show,onlineBookingLimit:2},claims,['A3']),/Limite/);
});
test('claims cannot overlap and release affects only its exact owner',()=>{
  const claims={};M.assign(claims,['A1'],{type:'lock',id:'l'});
  assert.throws(()=>M.assign(claims,['A1'],{type:'booking',id:'b'}),/disponibile/);
  M.release(claims,'booking','l');assert.ok(claims['A1']);
  M.release(claims,'lock','l');assert.deepEqual(claims,{});
});
test('expired local timers do not release seats before verified Stripe expiration',()=>{
  const claims={'A1':{type:'lock',id:'old',expiresAt:0}};
  assert.deepEqual(M.availability('a',show,claims).lockedSeats,['A1']);
});
test('server rejects inactive, closed, past and invalid-price shows',()=>{
  for(const patch of [{attivo:false},{prenotazioniChiuse:true},{data:'2000-01-01'},{prezzoBase:0},{prezzoBase:1.2}]) {
    assert.throws(()=>M.checkoutAllowed({...show,...patch},{},['A1']));
  }
});
test('request fingerprint is stable for reordered seats and changes with customer data',()=>{
  const c={firstName:'A',lastName:'B',email:'test@example.com',phone:'123'};
  assert.equal(M.fingerprint('s',['A1','A2'],c),M.fingerprint('s',['A2','A1'],c));
  assert.notEqual(M.fingerprint('s',['A1'],c),M.fingerprint('s',['A1'],{...c,email:'other@example.com'}));
  assert.throws(()=>M.validateCustomer({...c,email:'invalid'}));
});
test('availability never exposes names, booking ids or customer data',()=>{
  const payload=M.availability('a',show,{'A1':{type:'booking',id:'SECRET',online:false,customer:'PRIVATE'}});
  assert.equal(JSON.stringify(payload).includes('SECRET'),false);
  assert.equal(JSON.stringify(payload).includes('PRIVATE'),false);
});
