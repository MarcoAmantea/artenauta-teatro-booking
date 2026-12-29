'use strict';
const {createHmac,randomBytes}=require('node:crypto');

// Per warm instance. No extra Firestore operations and no contact details in logs.
function bookingThrottle({now=Date.now,windowMs=60000,limit=10,capacity=2048}={}) {
  const key=randomBytes(32);
  const recent=new Map();
  let cleanup;
  function expire(time) {
    for(const [id,bucket] of recent){
      if(time<bucket.until)break;
      recent.delete(id);
    }
  }
  function scheduleCleanup() {
    if(!recent.size || cleanup)return;
    const first=recent.values().next().value;
    cleanup=setTimeout(()=>{
      cleanup=null;
      expire(now());
      scheduleCleanup();
    },Math.max(1,first.until-now()));
    cleanup.unref();
  }
  function tag(value) {
    return createHmac('sha256',key).update(value).digest('hex');
  }
  return function allow(customer,requestId,showId) {
    const time=now();
    const keys=[tag(showId+':email:'+customer.email.trim().toLowerCase())];
    const phone=customer.phone.replace(/\D/g,'');
    if(phone.length>=7)keys.push(tag(showId+':phone:'+phone));
    expire(time);
    const attempt=tag(requestId);
    for(const id of keys){
      const bucket=recent.get(id);
      if(!bucket)continue;
      if(bucket.total>=limit*5)return false;
      if(!bucket.attempts.has(attempt) && bucket.attempts.size>=limit)return false;
    }
    for(const id of keys){
      if(!recent.has(id)){
        if(recent.size>=capacity)recent.delete(recent.keys().next().value);
        recent.set(id,{until:time+windowMs,attempts:new Set(),total:0});
      }
      const bucket=recent.get(id);
      bucket.attempts.add(attempt);
      bucket.total++;
    }
    scheduleCleanup();
    return true;
  };
}
module.exports={bookingThrottle};
