'use strict';
const HOLD_MS=10*60*1000;
const millis=v=>v?.toMillis?v.toMillis():typeof v==='number'?v:Date.parse(v);
function deadline(hold){return millis(hold.releaseAfter)||millis(hold.expiresAt);}
// A local clock never makes seats free: first close the Stripe checkout.
async function settleSession(stripe,session,{cancel=false,due=false}={}){
  if(session.status==='open'&&(cancel||due)){
    try{return await stripe.checkout.sessions.expire(session.id);}
    catch(error){
      // Payment may have won the race. Read authoritative status again.
      const latest=await stripe.checkout.sessions.retrieve(session.id);
      if(latest.status==='open')throw error;
      return latest;
    }
  }
  return session;
}
function makeLifecycle({db,store,M,getStripe,applySession,FieldPath,now=Date.now}){
  async function reconcile(doc,{cancel=false}={}){
    const hold=doc.data();
    if(!hold||hold.status!=='pending')return {status:hold?.status||'not_found'};
    const stripe=getStripe();let session;
    if(hold.sessionId)session=await stripe.checkout.sessions.retrieve(hold.sessionId);
    else {
      // Allow an in-flight create request to finish before looking for its result.
      if(!Number.isFinite(millis(hold.createdAt))||now()<deadline(hold)+60000)return {status:'pending'};
      let cursor,exhausted=false;
      for(let page=0;page<10;page++){
        const result=await stripe.checkout.sessions.list({limit:100,...(cursor?{starting_after:cursor}:{}),created:{gte:Math.floor(millis(hold.createdAt)/1000)-60,lte:Math.floor(millis(hold.expiresAt)/1000)+60}});
        session=result.data.find(s=>s.metadata?.lockId===doc.id&&s.metadata?.showId===hold.showId);
        if(session)break;
        if(!result.has_more){exhausted=true;break;}cursor=result.data.at(-1)?.id;
      }
      // Without a recorded mode, absence in one Stripe environment proves nothing.
      if(!session&&exhausted&&typeof hold.stripeLivemode==='boolean'){
        const live=/^[sr]k_live_/.test(process.env.STRIPE_SECRET_KEY||'');
        if(live!==hold.stripeLivemode)throw Error('stripe_mode_mismatch');
        await store.mutate(hold.showId,[doc.ref],ctx=>{
          if(ctx.docs[0]?.status!=='pending'||ctx.docs[0]?.sessionId)return;
          M.release(ctx.claims,'lock',doc.id);ctx.set(doc.ref,{status:'expired',releaseReason:'no_stripe_session'},{merge:true});
        });return {status:'expired'};
      }
      if(!session)return {status:'pending'};
    }
    if(session.metadata?.lockId!==doc.id||session.metadata?.showId!==hold.showId)throw Error('checkout_metadata_mismatch');
    session=await settleSession(stripe,session,{cancel,due:now()>=deadline(hold)});
    await applySession(session);
    return {status:session.status==='complete'&&session.payment_status==='paid'?'completed':session.status==='expired'?'expired':'pending',...(session.status==='complete'&&session.payment_status==='paid'?{sessionId:session.id}:{})};
  }
  // A warm worker can skip the cursor read until another full page is seen.
  let knownEmptyCursor=false;
  async function sweep(){
    const checkpoint=db.collection('systemJobs').doc('checkoutExpiry');
    const previous=knownEmptyCursor?null:(await checkpoint.get()).data();
    const cursor=previous?.cursor;
    let query=db.collection('blocchiPosti').where('status','==','pending').orderBy(FieldPath.documentId());
    if(cursor)query=query.startAfter(cursor);
    const batch=await query.limit(20).get();let unresolved=0;
    for(const doc of batch.docs){
      if(now()<deadline(doc.data()))continue;
      try{const result=await reconcile(doc);if(result.status==='pending')unresolved++;}
      catch(error){unresolved++;console.error('checkout_reconciliation_failed',{lockId:doc.id,code:error.code||error.type||'unknown'});}
    }
    // An empty queue needs no heartbeat write. Persist only pagination or recovery state.
    if(cursor || batch.size===20 || unresolved || previous?.unresolved){
      await checkpoint.set({cursor:batch.size===20?batch.docs.at(-1).id:null,lastRun:now(),unresolved});
    }
    knownEmptyCursor=batch.size<20 && !unresolved;
    return {checked:batch.size,unresolved};
  }
  return {reconcile,sweep};
}
module.exports={HOLD_MS,deadline,settleSession,makeLifecycle};
