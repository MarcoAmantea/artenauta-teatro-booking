'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {publishScheduled}=require('../editorial-schedule.cjs');

test('la pubblicazione a orario distingue link, vecchi file e video non pronti',async()=>{
  const past='2026-01-01T10:00:00Z';
  const file='video:12345678-1234-1234-1234-123456789abc/video.mp4';
  const clip=(id,url,scheduledAt=past)=>({id,kind:'video',title:id,visible:true,video:{url},scheduledAt});
  const items=[
    clip('youtube','https://www.youtube.com/watch?v=AbC123XYZ_0'),
    clip('vimeo','https://vimeo.com/123456789/a1b2c3d4'),
    {...clip('file'),video:{file}},
    clip('invalid','https://www.youtube.com.example.org/watch?v=AbC123XYZ_0'),
    clip('later','https://vimeo.com/123456789','2027-01-01T10:00:00Z'),
    {...clip('hidden','https://vimeo.com/123456789'),visible:false},
  ];
  const record=data=>({revision:2,payload:JSON.stringify(data)});
  const docs={draft:record({items,fileIndex:{private:[123]}}),public:record({items:[]})};
  const db={
    collection:()=>({doc:name=>name}),
    runTransaction:run=>run({get:async name=>({exists:!!docs[name],data:()=>docs[name]}),set:(name,value)=>{docs[name]=value;}}),
  };
  const publish=()=>publishScheduled(db,()=>1,Date.parse(past));
  assert.equal(await publish(),3);
  const live=JSON.parse(docs.public.payload);
  assert.deepEqual(live.items.map(x=>x.id).sort(),['file','vimeo','youtube']);
  assert.ok(live.items.every(x=>!x.scheduledAt));
  assert.deepEqual(docs.public.videoPaths,[file.slice(6)]);
  assert.equal(live.fileIndex,undefined);
  assert.ok(JSON.parse(docs.draft.payload).fileIndex);
  assert.equal(await publish(),0);
});
