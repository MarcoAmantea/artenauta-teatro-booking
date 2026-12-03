const {test}=require('node:test'),assert=require('node:assert/strict');const {handler}=require('../booking-management-http.cjs');
const response=()=>({headers:{},code:200,set(k,v){this.headers[k]=v;return this;},status(code){this.code=code;return this;},send(body){this.body=body;return this;}});
const details={status:'active',title:'<script>test</script>',name:'Anna & Marco',date:Date.parse('2030-01-04T19:45Z'),deadline:Date.parse('2030-01-02T19:45Z'),seats:['24','S-1'],amountTotal:2000,canCancel:true,reason:'Fino a 48 ore prima',payment:'Da pagare in cassa',revision:'fresh'};
test('GET and review never cancel; final POST requires confirmation and escapes all data',async()=>{
 let cancelled=0;const handle=handler({read:async()=>details,cancel:async(id,token,revision)=>{assert.equal(revision,'fresh');cancelled++;return {status:'cancelled'};}});
 const get=response();await handle({method:'GET',query:{id:'booking',token:'token',action:'cancel',confirm:'yes'}},get);assert.equal(cancelled,0);assert.match(get.body,/&lt;script&gt;/);assert.doesNotMatch(get.body,/<script>/);assert.match(get.body,/20:45/);assert.match(get.body,/Poltrona 24/);assert.equal(get.headers['Cache-Control'],'no-store, private');
 const review=response();await handle({method:'POST',body:{id:'booking',token:'token',action:'review'}},review);assert.equal(cancelled,0);assert.match(review.body,/type="checkbox".*required/);assert.match(review.body,/Conferma annullamento/);
 await handle({method:'POST',body:{id:'booking',token:'token',action:'cancel',revision:'fresh'}},response());assert.equal(cancelled,0);
 const final=response();await handle({method:'POST',body:{id:'booking',token:'token',action:'cancel',confirm:'yes',revision:'fresh'}},final);assert.equal(cancelled,1);assert.match(final.body,/Prenotazione annullata/);
});
test('paid pages have no cancellation form and invalid links expose no private errors',async()=>{
 let res=response();await handler({read:async()=>({...details,isPaid:true,canCancel:false})})({method:'GET',query:{id:'b',token:'t'}},res);assert.doesNotMatch(res.body,/<form|auditoriumTicket|stampa/i);
 assert.match(res.body,/Prenotazione confermata/);
 res=response();await handler({read:async()=>{throw new Error('private name');}})({method:'GET',query:{id:'b',token:'t'}},res);assert.equal(res.code,400);assert.doesNotMatch(res.body,/private name/);
});
