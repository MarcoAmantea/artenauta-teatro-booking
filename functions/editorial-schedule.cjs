'use strict';

const limit=420000;
const scheduleKinds=new Set(['news','press','video','presskit','section','guide','production']);
const videoPath=entry=>['video','production','tour'].includes(entry.kind)&&/^video:[a-f0-9-]{36}\/video\.(mp4|webm)$/.test(entry.video?.file||'')?entry.video.file:'';
// Match only the canonical links saved by the editorial panel.
const linkedVideo=entry=>typeof entry.video?.url==='string'&&/^https:\/\/(?:www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}|vimeo\.com\/[1-9]\d{0,14}(?:\/[a-zA-Z0-9]{6,64})?)$/.test(entry.video.url);
const ids=(items,prefix,refs)=>[...new Set(items.flatMap(refs).filter(ref=>typeof ref==='string'&&ref.startsWith(prefix)).map(ref=>ref.slice(prefix.length)))];
const read=snapshot=>{
  if(!snapshot.exists)return null;
  const fields=snapshot.data();
  const data=JSON.parse(fields.payload);
  if(!Array.isArray(data.items))throw Error('Invalid editorial snapshot');
  return {...fields,data};
};

async function publishScheduled(db,serverTimestamp,now=Date.now()){
  const collection=db.collection('editoriale');
  const draftRef=collection.doc('draft');
  const publicRef=collection.doc('public');
  return db.runTransaction(async tx=>{
    const draft=read(await tx.get(draftRef));
    if(!draft)return 0;
    const due=draft.data.items.filter(entry=>entry.visible===true&&entry.title&&scheduleKinds.has(entry.kind)&&(entry.kind!=='video'||videoPath(entry)||linkedVideo(entry))&&Date.parse(entry.scheduledAt)<=now)
      .sort((a,b)=>a.scheduledAt.localeCompare(b.scheduledAt));
    if(!due.length)return 0;
    const live=read(await tx.get(publicRef));
    if(!live)return 0;

    let next=live.data;
    const promoted=new Set();
    for(const entry of due){
      const {scheduledAt,...published}=entry;
      const feature=entry.kind==='news'&&draft.data.featured===entry.id&&(!draft.data.featuredUntil||Date.parse(draft.data.featuredUntil)>now);
      const candidate={...next,...(feature?{featured:entry.id,featuredUntil:draft.data.featuredUntil||''}:{}),
        items:[published,...next.items.filter(item=>item.id!==entry.id)]};
      if(candidate.items.length+(candidate.archive||[]).reduce((n,p)=>n+p.count,0)>5000||Buffer.byteLength(JSON.stringify(candidate))>limit)continue;
      promoted.add(entry.id);
      next=candidate;
    }
    if(!promoted.size)throw Error('La pubblicazione programmata supera la capacità editoriale.');

    const updatedDraft=draft.data.items.map(entry=>{
      if(!promoted.has(entry.id))return entry;
      const {scheduledAt,...published}=entry;
      return published;
    });
    const revision=Math.max(draft.revision,live.revision)+1;
    const updatedAt=serverTimestamp();
    tx.set(collection.doc('history-'+(live.revision%8)),{revision:live.revision,updatedAt,payload:live.payload});
    tx.set(draftRef,{...(draft.layout===4?{layout:4}:{}),revision,updatedAt,payload:JSON.stringify({...draft.data,items:updatedDraft})});
    const pageCovers=Object.values(next.pageCovers||{});
    // Existing archive pages are immutable. Due entries are promoted into the
    // main document until the next editorial save repacks them.
    const retain=(field,values)=>next.archive?[...new Set([...(live[field]||[]),...values])]:values;
    tx.set(publicRef,{
      ...(live.layout===4?{layout:4,pageIds:live.pageIds||[]}:{}),
      revision,updatedAt,payload:JSON.stringify(next),
      mediaIds:retain('mediaIds',ids([...next.items,...pageCovers],'cms:',entry=>[entry?.image,entry?.mobileImage,...(entry?.photos||[]).map(photo=>photo.image)])),
      documentIds:retain('documentIds',ids(next.items,'doc:',entry=>[entry.document])),
      videoPaths:retain('videoPaths',ids(next.items,'video:',entry=>[videoPath(entry)]))
    });
    return promoted.size;
  });
}
module.exports={publishScheduled};
