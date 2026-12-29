'use strict';

// The browser can only request a subset of a preview. Never accept a collection,
// bucket, file path or usage count from the client.
const BATCH=6;
const DAY=86400000;
const names=['draft','public',...Array.from({length:8},(_,i)=>'history-'+i)];
function target(key){
  if(typeof key!=='string')return null;
  if(/^cms:[a-z0-9-]{1,89}$/.test(key))return {path:'editorialMedia/'+key.slice(4),field:'image'};
  if(/^doc:[a-z0-9-]{1,89}$/.test(key))return {path:'editorialDocuments/'+key.slice(4),field:'pdf'};
  if(/^video:[a-f0-9-]{36}\/video\.(mp4|webm)$/.test(key))return {path:'editorialVideos/'+key.slice(6)};
  return null;
}
function ensure(ok,message='Controllo incompleto. Nessun file eliminato.'){
  if(!ok)throw Error(message);
}
function references(data,fields){
  // Read raw snapshots, including hidden, scheduled and legacy content. The
  // private fileIndex is an inventory, never evidence of a live reference.
  const refs=new Set();
  const walk=value=>{
    if(typeof value==='string'){
      if(target(value))refs.add(value);
      if(/editorial(Media|Documents|Videos)/i.test(value)){
        const plain=value.replace(/%2f/ig,'/');
        for(const m of plain.matchAll(/editorial(Media|Documents|Videos)\/([a-z0-9-]+(?:\/video\.(?:mp4|webm))?)/ig)){
          refs.add(({Media:'cms:',Documents:'doc:',Videos:'video:'})[m[1]]+m[2]);
        }
      }
    }else if(value&&typeof value==='object')Object.values(value).forEach(walk);
  };
  const {fileIndex,...content}=data;
  walk(content);
  for(const [name,prefix] of [['mediaIds','cms:'],['documentIds','doc:'],['videoPaths','video:']]){
    if(fields[name]===undefined)continue;
    ensure(Array.isArray(fields[name]));
    for(const id of fields[name]){
      ensure(typeof id==='string');
      refs.add(prefix+id);
    }
  }
  return refs;
}
async function inspect(tx,db,expected){
  const snapshots=await tx.getAll(...names.map(name=>db.doc('editoriale/'+name)));
  const used=new Set(),history=new Set();
  let draft;
  const pages=new Map();
  for(const snap of snapshots){
    if(!snap.exists)continue;
    const fields=snap.data();
    const data=JSON.parse(fields.payload);
    ensure([2,3].includes(data?.version)&&Array.isArray(data.items)&&Number.isSafeInteger(fields.revision));
    if(snap.id==='draft')draft={...fields,data};
    const set=snap.id.startsWith('history-')?history:used;
    for(const ref of references(data,fields))set.add(ref);
    if(data.archive!==undefined){
      ensure(Array.isArray(data.archive));
      for(const {key} of data.archive){
        ensure(typeof key==='string'&&/^[a-f0-9]{64}$/.test(key));
        if(!pages.has(key)||set===used)pages.set(key,set);
      }
    }
  }
  // Inspect each distinct page only once across current and historical versions.
  const keys=[...pages.keys()];
  for(let offset=0;offset<keys.length;offset+=12){
    const rows=await tx.getAll(...keys.slice(offset,offset+12).map(key=>db.doc('editorialPages/'+key)));
    for(const row of rows){
      ensure(row.exists);
      const payload=row.data().payload;
      ensure(require('node:crypto').createHash('sha256').update(payload).digest('hex')===row.id);
      const items=JSON.parse(payload);
      ensure(Array.isArray(items));
      for(const ref of references({items},{}))pages.get(row.id).add(ref);
    }
  }
  ensure(draft,'Salva la bozza prima di liberare spazio.');
  ensure(draft.revision===expected,'La bozza è cambiata. Ricarica la redazione prima di continuare.');
  const index=draft.data.fileIndex||{};
  ensure(typeof index==='object'&&!Array.isArray(index));
  const candidates=Object.keys(index).filter(key=>target(key)&&!used.has(key)&&!history.has(key)).sort();
  return {draft,candidates,historyOnly:[...history].filter(key=>!used.has(key)).length};
}
async function measure(tx,db,bucket,ref,now){
  const {path,field}=target(ref);
  let size,version,created;
  if(field){
    const snapshot=await tx.get(db.doc(path));
    if(!snapshot.exists)return null;
    const record=snapshot.data();
    if(typeof record[field]!=='string'||!record[field].length)return null;
    size=Buffer.byteLength(record[field]);
    created=snapshot.createTime.toMillis();
    version=snapshot.updateTime.seconds+'.'+snapshot.updateTime.nanoseconds;
  }else{
    let meta;
    try{[meta]=await bucket().file(path).getMetadata();}
    catch(error){if(error.code===404)return null;throw error;}
    size=Number(meta.size);
    version=String(meta.generation);
    created=Date.parse(meta.timeCreated);
    ensure(/^[1-9]\d+$/.test(version));
  }
  if(!Number.isFinite(created)||created>now-DAY||!Number.isSafeInteger(size)||size<=0)return null;
  return {ref,size,version,created};
}
function makeCleanup({db,bucket,timestamp,clock=Date.now}){
  return async function cleanup(input){
    const {action,revision,files,after=''}=input;
    const remove=action==='delete';
    ensure((action==='preview'||remove)&&Number.isSafeInteger(revision)&&revision>=0);
    ensure(after===''||target(after));
    if(remove){
      ensure(input.confirm===true&&Array.isArray(files)&&files.length>0&&files.length<=BATCH);
      ensure(files.every(file=>target(file?.ref)&&typeof file.version==='string'));
      ensure(new Set(files.map(file=>file.ref)).size===files.length);
    }
    const now=clock();
    const result=await db.runTransaction(async tx=>{
      const {draft,candidates,historyOnly}=await inspect(tx,db,revision);
      const remaining=remove?files.map(file=>file.ref):candidates.filter(key=>key>after);
      const keys=remaining.slice(0,BATCH);
      const changed='Un file è cambiato o è tornato in uso. Ripeti il controllo.';
      ensure(keys.every(key=>candidates.includes(key)),changed);
      const records=await Promise.all(keys.map(key=>measure(tx,db,bucket,key,now)));
      if(!remove)return {files:records.filter(Boolean),skipped:records.filter(x=>!x).length,
        after:remaining.length>BATCH?keys.at(-1):'',historyOnly,revision};
      ensure(records.every((file,i)=>file&&file.version===files[i].version),changed);
      // Fence older editor sessions before touching Storage. Old film files
      // cannot be added by URL, only restored from an existing protected snapshot.
      const next=revision+1;
      for(const file of records){
        const {field,path}=target(file.ref);
        if(field)tx.delete(db.doc(path));
        delete draft.data.fileIndex[file.ref];
      }
      tx.update(db.doc('editoriale/draft'),{payload:JSON.stringify(draft.data),revision:next,updatedAt:timestamp()});
      return {files:records,revision:next};
    });
    if(!remove)return result;
    // Storage calls must not run inside a retryable Firestore transaction.
    const removed=[],failed=[];
    for(const file of result.files){
      const {path,field}=target(file.ref);
      if(!field){
        try{
          await bucket().file(path,{preconditionOpts:{ifGenerationMatch:file.version}}).delete();
        }catch(error){
          if(error.code!==404){failed.push(file);continue;}
        }
      }
      removed.push(file.ref);
    }
    if(failed.length){
      // Restore only the index entries of failed deletions, never a stale draft.
      result.revision=await db.runTransaction(async tx=>{
        const ref=db.doc('editoriale/draft');
        const snap=await tx.get(ref);
        const current=snap.data(),data=JSON.parse(current.payload);
        data.fileIndex??={};
        for(const file of failed)data.fileIndex[file.ref]??=[file.size];
        const payload=JSON.stringify(data);
        ensure(Buffer.byteLength(payload)<=420000,'Indice pieno. Ricarica la redazione e verifica i video.');
        tx.update(ref,{payload,revision:current.revision+1,updatedAt:timestamp()});
        return current.revision===result.revision?current.revision+1:null;
      });
    }
    return {removed,failed:failed.map(file=>file.ref),revision:result.revision};
  };
}
module.exports={makeCleanup};
