'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeCleanup}=require('../editorial-cleanup.cjs');
const video='video:12345678-1234-1234-1234-123456789abc/video.mp4';
const now=1800000000000;
const record=data=>({revision:4,payload:JSON.stringify({version:3,items:[],...data})});

function fixture(){
  const index=['cms:unused','doc:pdf',video,'cms:in-use','cms:old','cms:future','cms:mobile','cms:cover','cms:album','cms:raw','cms:recent','cms:link'];
  const page=record({items:[{image:'cms:in-use'}]});
  page.mediaIds=['raw'];
  const docs={
    'editoriale/public':page,
    'editoriale/draft':record({fileIndex:Object.fromEntries(index.map(id=>[id,[0]])),
      pageCovers:{news:{image:'cms:cover',mobileImage:'cms:mobile'}},
      items:[{scheduledAt:'2030-01-01',image:'cms:future'},{visible:false,photos:[{image:'cms:album'}]},
        {link:'https://example.org/editorialMedia/link'}]}),
    'editoriale/history-7':record({items:[{image:'cms:old'}]}),
    'editorialMedia/unused':{image:'ABC'},
    'editorialMedia/recent':{image:'New'},
    'editorialDocuments/pdf':{pdf:'123456'},
  };
  const deletes=[];
  const snap=path=>({
    exists:!!docs[path],id:path.split('/')[1],data:()=>structuredClone(docs[path]),
    updateTime:{seconds:14,nanoseconds:17},
    createTime:{toMillis:()=>path.endsWith('recent')?now-1500:now-86400001},
  });
  const db={
    doc:path=>path,
    runTransaction:async fn=>{
      const changes=[];
      const answer=await fn({
        getAll:async(...paths)=>paths.map(snap),get:async path=>snap(path),
        delete:path=>changes.push(()=>{delete docs[path];}),
        update:(path,value)=>changes.push(()=>Object.assign(docs[path],value)),
      });
      changes.forEach(change=>change());
      return answer;
    },
  };
  const config={deny:false};
  const bucket=()=>({file:(path,opts)=>({
    getMetadata:async()=>[{generation:'12345678912345678',timeCreated:new Date(now-90000000).toISOString(),size:'2048'}],
    delete:async()=>{
      assert.equal(docs['editoriale/draft'].revision,5);
      assert.equal(opts.preconditionOpts.ifGenerationMatch,'12345678912345678');
      if(config.deny)throw Error('Storage unavailable');
      deletes.push(path);
    },
  })});
  const cleanup=makeCleanup({db,bucket,timestamp:()=>now,clock:()=>now});
  const preview=(after='')=>cleanup({action:'preview',revision:4,after});
  const remove=(files,options)=>cleanup({action:'delete',confirm:true,revision:4,files,...options});
  return {docs,config,preview,remove,deletes};
}
test('anteprima senza scritture, protegge cronologia, bozze, allegati, copertine, file recenti e link',async()=>{
  const {preview,docs,deletes}=fixture();
  const copy=structuredClone(docs);
  const result=await preview();
  assert.deepEqual(result.files.map(file=>file.ref),['cms:unused','doc:pdf',video]);
  assert.equal(result.historyOnly,1);
  assert.equal(result.skipped,1);
  assert.deepEqual(docs,copy);
  assert.deepEqual(deletes,[]);
});
test('elimina solo la selezione, aggiorna indice e revisione, impedisce il riuso della conferma',async()=>{
  const {preview,remove,docs,deletes}=fixture();
  const {files}=await preview();
  const answer=await remove([files[0],files[2]]);
  assert.deepEqual(answer.removed,['cms:unused',video]);
  assert.equal(answer.revision,5);
  assert.ok(docs['editorialDocuments/pdf']);
  assert.ok(!docs['editorialMedia/unused']);
  assert.deepEqual(deletes,['editorialVideos/'+video.slice(6)]);
  const {fileIndex}=JSON.parse(docs['editoriale/draft'].payload);
  assert.ok(!fileIndex[video]&&!fileIndex['cms:unused']&&fileIndex['doc:pdf']);
  await assert.rejects(remove(files),/cambiata/);
});
test('blocca tutto se ricompare un solo riferimento fra controllo e conferma',async()=>{
  for(const name of ['public','draft','history-0','history-7']){
    const {preview,remove,docs,deletes}=fixture();
    const {files}=await preview();
    const key='editoriale/'+name;
    const data=JSON.parse((docs[key]||record({})).payload);
    data.items.push({video:{file:video}});
    docs[key]=record(data);
    await assert.rejects(remove(files),/tornato in uso/);
    assert.ok(docs['editorialMedia/unused']&&docs['editorialDocuments/pdf']);
    assert.deepEqual(deletes,[]);
  }
});
test('rifiuta selezioni arbitrarie, duplicate, non confermate, sostituite o non verificabili',async()=>{
  const {preview,remove,docs,deletes}=fixture();
  const {files}=await preview();
  for(const ref of ['doc:../other','cms:in-use','cms:recent','cms:unknown','video:../video.mp4','https://youtu.be/AbC123XYZ_0']){
    await assert.rejects(remove([{ref,version:'14.17'}]));
  }
  await assert.rejects(remove(files,{confirm:false}));
  await assert.rejects(remove([files[0],files[0]]));
  await assert.rejects(remove([{...files[0],version:'14.21'}]));
  docs['editoriale/history-2']={revision:1,payload:'{}'};
  await assert.rejects(remove(files));
  assert.equal(docs['editoriale/draft'].revision,4);
  assert.deepEqual(deletes,[]);
});
test('un video non eliminabile resta indicizzato e non viene contato fra i file liberati',async()=>{
  const {preview,remove,docs,config}=fixture();
  const {files}=await preview();
  config.deny=true;
  const result=await remove(files);
  assert.deepEqual(result.failed,[video]);
  assert.deepEqual(result.removed,['cms:unused','doc:pdf']);
  assert.deepEqual(JSON.parse(docs['editoriale/draft'].payload).fileIndex[video],[2048]);
});

test('la funzione rifiuta visitatori, redattori semplici e permessi editoriali incompleti',async()=>{
  const cleanup=require('../index.js').cleanupEditorialFiles;
  for(const auth of [undefined,{token:{siteEditor:true}},{token:{admin:'true'}},{token:{editorialAdmin:true}},{token:{siteEditor:true,editorialAdmin:'true'}}]){
    for(const action of ['preview','delete']){
      await assert.rejects(cleanup.run({auth,data:{action}}),{code:'permission-denied'});
    }
  }
});

test('controlli a gruppi limitati senza saltare i file successivi',async()=>{
  const {docs,preview,remove}=fixture();
  const data=JSON.parse(docs['editoriale/draft'].payload);
  for(let i=0;i<8;i++){
    data.fileIndex['cms:extra-'+i]=[1];
    docs['editorialMedia/extra-'+i]={image:'a'};
  }
  docs['editoriale/draft']=record(data);
  const batch=await preview();
  assert.equal(batch.files.length,6);
  assert.equal(batch.after,'cms:extra-5');
  const next=await preview(batch.after);
  assert.equal(next.files[0].ref,'cms:extra-6');
  await assert.rejects(remove([...batch.files,...next.files]));
});

test('protegge immagini e filmati delle pagine archiviate e blocca una pagina mancante',async()=>{
  const {preview,remove,docs}=fixture();
  const {files}=await preview();
  const payload=JSON.stringify([{image:'cms:unused',video:{file:video}}]);
  const key=require('node:crypto').createHash('sha256').update(payload).digest('hex');
  docs['editoriale/history-4']=record({archive:[{key}]});
  await assert.rejects(preview());
  docs['editorialPages/'+key]={payload};
  assert.deepEqual((await preview()).files.map(row=>row.ref),['doc:pdf']);
  await assert.rejects(remove(files),/tornato in uso/);
  assert.ok(docs['editorialMedia/unused']);
});
test('un amministratore editoriale può pulire i file ma non amministrare la biglietteria',async()=>{
  const api=require('../index.js');
  const editor={token:{siteEditor:true,editorialAdmin:true}};
  // Invalid requests stop at validation, before any database access.
  for(const auth of [editor,{token:{admin:true}}]){
    for(const action of ['preview','delete']){
      await assert.rejects(api.cleanupEditorialFiles.run({auth,data:{action,revision:-1}}),{code:'failed-precondition'});
    }
  }
  for(const name of ['adminGetSiteSettings','adminSaveShow','adminAddBooking','adminDeleteShow']){
    await assert.rejects(api[name].run({auth:editor,data:{}}),{code:'permission-denied'});
  }
});
