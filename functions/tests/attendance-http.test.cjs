const {test}=require('node:test');
const assert=require('node:assert/strict');
const {handler}=require('../attendance-http.cjs');
const response=()=>({code:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(n){this.code=n;return this;},send(body){this.body=body;return this;}});
test('attendance link previews never confirm; explicit POST confirms and HTML escapes show details',async()=>{
 const calls=[];
 const handle=handler({resolve:async(id,token,confirm)=>{calls.push(confirm);return confirm?{status:'confirmed'}:{status:'pending',title:'<script>alert(1)</script>',seats:['A1'],deadline:Date.now()+86400000};}});
 const get=response();await handle({method:'GET',query:{id:'booking',token:'token'}},get);
 assert.equal(calls[0],false);assert.ok(get.body.includes('method="post"'));assert.ok(get.body.includes('&lt;script&gt;'));assert.ok(!get.body.includes('<script>'));
 assert.equal(get.headers['Cache-Control'],'no-store');assert.equal(get.headers['Referrer-Policy'],'no-referrer');
 const post=response();await handle({method:'POST',body:{id:'booking',token:'token'}},post);assert.equal(calls[1],true);assert.match(post.body,/Presenza confermata/);
});
test('invalid attendance links disclose no private data',async()=>{
 const handle=handler({resolve:async()=>{throw new Error('private booking information');}}),res=response();
 await handle({method:'GET',query:{}},res);assert.equal(res.code,400);assert.ok(!res.body.includes('private booking information'));
});

test('a reminder without a deadline keeps the confirmation button and the reserved seats',async()=>{
 const handle=handler({resolve:async()=>({status:'pending',title:'Prova',seats:['A1'],deadline:null})});
 const res=response();
 await handle({method:'GET',query:{id:'booking',token:'token'}},res);
 assert.match(res.body,/Confermo la presenza/);
 assert.match(res.body,/I posti restano riservati/);
 assert.doesNotMatch(res.body,/Conferma entro|posti saranno liberati/);
});
