import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {studioSchemaSql,userPrefix,MEMBER} from './sqlite-schema.mjs';
import vm from 'node:vm';
import ts from 'typescript';
// Run the real library functions with an in-memory D1-compatible SQLite binding
// and private object storage. Image jobs are past rows made with an image engine
// that was removed (Higgsfield): nothing creates new ones, and no provider is called.
async function harness(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(studioSchemaSql());
 const db={prepare(sql){let values=[];return{bind(...v){values=v;return this},async first(){return sqlite.prepare(sql).get(...values)||null},async all(){return{results:sqlite.prepare(sql).all(...values)}},async run(){return{meta:{changes:sqlite.prepare(sql).run(...values).changes}}}}},async batch(list){const out=[];for(const s of list)out.push(await s.run());return out}};
 const objects=new Map();const store={async list({prefix,cursor}){const keys=[...objects.keys()].filter(k=>k.startsWith(prefix)).sort();const start=Number(cursor||0),page=keys.slice(start,start+30);return{objects:page.map(key=>({key})),truncated:start+30<keys.length,cursor:String(start+30)}},async get(k){const item=objects.get(k);if(!item)return null;return{body:new Blob([item.bytes]).stream(),size:item.bytes.length,httpMetadata:item.metadata,arrayBuffer:async()=>item.bytes.buffer,json:async()=>JSON.parse(new TextDecoder().decode(item.bytes))}},async head(k){return objects.has(k)?{size:objects.get(k).bytes.length}:null},async put(k,v,o={}){const bytes=new Uint8Array(await new Response(v).arrayBuffer());objects.set(k,{bytes,metadata:o.httpMetadata})},async delete(k){objects.delete(k)}};
 const calls=[];let handler=async()=>{throw new Error('Unexpected provider call')};
 const sandbox=vm.createContext({crypto,Buffer,TextEncoder,TextDecoder,URL,Headers,Response,Request,Blob,AbortSignal,TransformStream,Uint8Array,Date,console,fetch:async(...args)=>{calls.push(args);return handler(...args)}});
 class StudioError extends Error{constructor(message,status=400){super(message);this.status=status}}
 const stub=new vm.SyntheticModule(['bucket','context','StudioError','validId','imageKey','str','imageType'],function(){this.setExport('str',(v,max=2000)=>typeof v==='string'?v.trim().slice(0,max):'');this.setExport('imageType',bytes=>bytes[0]===137?'image/png':null);this.setExport('bucket',x=>x);this.setExport('context',()=>{});this.setExport('StudioError',StudioError);this.setExport('validId',x=>typeof x==='string'&&/^[a-z0-9-]{8,80}$/.test(x));this.setExport('imageKey',(p,id)=>p+'images/'+id)},{context:sandbox});
 const modules=new Map();async function module(name){if(name==='studio-server')return stub;if(modules.has(name))return modules.get(name);const code=ts.transpileModule(readFileSync(new URL('../lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;const m=new vm.SourceTextModule(code,{context:sandbox});modules.set(name,m);await m.link(spec=>module(spec.replace('./','')));return m}
 const libraryModule=await module('visual-library');await libraryModule.evaluate();const library=libraryModule.namespace;const ctx={DB:db,BUCKET:store,prefix:userPrefix('a'),...MEMBER};
 for(const id of ['source-1234','mood-1234'])await store.put(ctx.prefix+'images/'+id,'image',{httpMetadata:{contentType:'image/png'}});
 // A past image job, as the removed engine left it.
 async function pastJob(status,{owner=ctx.prefix,model='marketing-studio/image/sunburst'}={}){const id=crypto.randomUUID(),now=Date.now();const visual={id,title:'Campaign · 01',src:'/api/assets/'+id,status:'pending',provider:'higgsfield',model,sourceId:'source-1234',moodId:'mood-1234',createdAt:new Date(now).toISOString()};await db.prepare('INSERT INTO image_jobs(id,org_id,owner,payer,status,data,estimate,reserved_day,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,'nmesis',owner,'orgs/nmesis/keys/',status,JSON.stringify({visual}),2000000,'2026-10-06',now,now).run();return id}
 const jobRow=id=>db.prepare('SELECT * FROM image_jobs WHERE id=?').bind(id).first();
 return {library,store,ctx,db,objects,calls,pastJob,jobRow,close:()=>sqlite.close()};
}
test('stalled synchronous requests stop spinning without mutating records or starting a paid retry',async()=>{const h=await harness();try{
 const old={id:'stalled-1234',title:'Demo · 01',status:'pending',provider:'openai',createdAt:new Date(Date.now()-11*60_000).toISOString(),sourceId:'source-1234',src:'/api/assets/stalled-1234'};
 await h.store.put(h.ctx.prefix+'visuals/'+old.id+'.json',JSON.stringify(old));
 const result=(await h.library.visualLibrary(h.ctx)).visuals.find(v=>v.id===old.id);assert.equal(result.status,'failed');assert.equal(result.jobStatus,'interrupted');assert.match(result.error,/No automatic retry/);
 assert.equal((await(await h.store.get(h.ctx.prefix+'visuals/'+old.id+'.json')).json()).status,'pending');assert.equal(h.calls.length,0);
 // A late saved image wins over the stale record on the next read.
 await h.store.put(h.ctx.prefix+'images/'+old.id,'image');assert.equal((await h.library.resolveVisual(h.ctx,old)).status,'ready');
 await h.library.deleteVisual(h.ctx,old.id);assert.equal((await h.library.visualLibrary(h.ctx)).visuals.length,0);await h.library.restoreVisual(h.ctx,old.id);assert.equal((await h.library.visualLibrary(h.ctx)).visuals[0].status,'ready');
}finally{h.close()}});

test('recent and asynchronous provider requests are never expired by synchronous recovery',async()=>{const h=await harness();try{
 const base={id:'active-1234',status:'pending',provider:'openai',createdAt:new Date().toISOString()};
 assert.equal((await h.library.resolveVisual(h.ctx,base)).status,'pending');
 assert.equal((await h.library.resolveVisual(h.ctx,{...base,createdAt:'invalid'})).status,'pending');
 assert.equal((await h.library.resolveVisual(h.ctx,{...base,provider:'google',createdAt:'2020-01-01'})).jobStatus,'interrupted');assert.equal(h.calls.length,0);
}finally{h.close()}});

test('library paginates all saved visuals, recovers existing files and flags missing completed images',async()=>{const h=await harness();try{
 for(let i=0;i<75;i++){const id='saved-'+String(i).padStart(4,'0');await h.store.put(h.ctx.prefix+'visuals/'+id+'.json',JSON.stringify({id,src:'/api/assets/'+id,title:id,status:i===1?'failed':'ready',createdAt:new Date(1000+i).toISOString()}));if(i!==2)await h.store.put(h.ctx.prefix+'images/'+id,'image')}
 const {visuals}=await h.library.visualLibrary(h.ctx);assert.equal(visuals.length,75);assert.equal(visuals[0].id,'saved-0074');assert.equal(visuals.find(v=>v.id==='saved-0001').status,'ready');assert.match(visuals.find(v=>v.id==='saved-0002').error,/missing/);
}finally{h.close()}});

test('past image jobs: a finished one shows as ready, one that never finished reads as failed, and none calls a provider',async()=>{const h=await harness();try{
 const ready=await h.pastJob('ready');await h.store.put(h.ctx.prefix+'images/'+ready,'image');
 const stuck={};for(const status of ['queued','in_progress','unknown','submitting','archiving','quoted'])stuck[status]=await h.pastJob(status);
 const {visuals}=await h.library.visualLibrary(h.ctx);
 const shown=id=>visuals.find(v=>v.id===id);
 assert.equal(shown(ready).status,'ready');assert.equal(shown(ready).provider,undefined,'no engine name reaches the page');
 for(const [status,id] of Object.entries(stuck)){assert.equal(shown(id).status,'failed',status);assert.equal(shown(id).jobStatus,status);assert.match(shown(id).error,/no longer available/,status);assert.doesNotMatch(shown(id).error,/higgsfield/i,status)}
 assert.equal(h.calls.length,0);
}finally{h.close()}});

test('empty cleanup archives drafts but keeps assets, unfinished jobs, other users and reserved spending',async()=>{const h=await harness();try{
 const ids={};for(const status of ['draft','quoted','failed','queued','in_progress','unknown','submitting','archiving','ready'])ids[status]=await h.pastJob(status);
 const asset=await h.pastJob('draft');await h.store.put(h.ctx.prefix+'images/'+asset,'image');const other=await h.pastJob('draft',{owner:userPrefix('b')});
 for(const [id,status] of [['empty-old','pending'],['empty-fail','failed'],['lost-ready','ready'],['active-new','pending']])await h.store.put(h.ctx.prefix+'visuals/'+id+'.json',JSON.stringify({id,status,createdAt:id==='active-new'?new Date().toISOString():'2025-01-01T00:00:00Z'}));
 const spent=()=>h.db.prepare('SELECT sum(estimate) AS spent FROM image_jobs WHERE reserved_day IS NOT NULL').first();
 const before=await spent();const result=await h.library.cleanEmptyVisuals(h.ctx);assert.equal(result.removed,5);
 for(const status of ['draft','quoted','failed'])assert.equal((await h.jobRow(ids[status])).status,'archived');
 for(const status of ['queued','in_progress','unknown','submitting','archiving','ready'])assert.equal((await h.jobRow(ids[status])).status,status);
 assert.equal((await h.jobRow(asset)).status,'draft');assert.equal((await h.jobRow(other)).status,'draft');
 assert.ok(h.objects.has(h.ctx.prefix+'visuals/lost-ready.json'));assert.ok(h.objects.has(h.ctx.prefix+'visuals/active-new.json'));assert.ok(h.objects.has(h.ctx.prefix+'archived-visuals/empty-old.json'));
 assert.deepEqual(await spent(),before);assert.equal((await h.library.cleanEmptyVisuals(h.ctx)).removed,0);
}finally{h.close()}});

test('delete and restore hide saved visuals and past jobs while preserving files, references and billing',async()=>{const h=await harness();try{
 const id='openai-saved';const visual={id,title:'Saved visual',src:'/api/assets/'+id,status:'ready',createdAt:new Date().toISOString(),moodId:'mood-1234',sourceId:'source-1234'};
 await h.store.put(h.ctx.prefix+'visuals/'+id+'.json',JSON.stringify(visual));await h.store.put(h.ctx.prefix+'images/'+id,'original bytes');
 const job=await h.pastJob('ready');await h.store.put(h.ctx.prefix+'images/'+job,'past job bytes');
 for(const target of [id,job]){
  await h.library.deleteVisual(h.ctx,target);await h.library.deleteVisual(h.ctx,target);
  assert.ok(!(await h.library.visualLibrary(h.ctx)).visuals.some(v=>v.id===target));assert.ok((await h.library.visualLibrary(h.ctx,true)).visuals.some(v=>v.id===target));
  assert.ok(await h.store.head(h.ctx.prefix+'images/'+target));
  await assert.rejects(()=>h.library.restoreVisual({...h.ctx,prefix:'other/'},target),/not found/);
  await h.library.restoreVisual(h.ctx,target);assert.ok((await h.library.visualLibrary(h.ctx)).visuals.some(v=>v.id===target));
 }
 const after=await h.jobRow(job);assert.equal(after.estimate,2000000);assert.equal(after.reserved_day,'2026-10-06');assert.equal(after.status,'ready');
 assert.ok(await h.store.head(h.ctx.prefix+'images/source-1234'));assert.equal((await h.library.visualLibrary(h.ctx,true)).visuals.length,0);
}finally{h.close()}});

test('deleting: another company or another maker is refused; a past job that can no longer finish may go; a pending generation may not',async()=>{const h=await harness();try{
 const job=await h.pastJob('queued');await assert.rejects(()=>h.library.deleteVisual({...h.ctx,org:'other-co',prefix:'orgs/other-co/users/'+userPrefix('b').split('/')[3]+'/'},job),/not found/);await assert.rejects(()=>h.library.deleteVisual({...h.ctx,role:'creator',prefix:userPrefix('b')},job),/Only the person who made this/);
 await h.library.deleteVisual(h.ctx,job);assert.ok((await h.library.deletedVisualIds(h.ctx)).has(job));assert.equal((await h.jobRow(job)).status,'queued','the row and its billing stay');
 await h.store.put(h.ctx.prefix+'visuals/pending-1234.json',JSON.stringify({id:'pending-1234',status:'pending',createdAt:new Date().toISOString()}));await assert.rejects(()=>h.library.deleteVisual(h.ctx,'pending-1234'),/finish/);
 await assert.rejects(()=>h.library.deleteVisual(h.ctx,'../image'),/not found/);
}finally{h.close()}});

test('a generation that never answers is failed by the stall check within its timeout',async()=>{const h=await harness();try{
 const at=ms=>new Date(Date.now()-ms).toISOString(),base={id:'no-answer-1234',title:'Demo · 01',status:'pending',provider:'openai',sourceId:'source-1234',src:'/api/assets/no-answer-1234'};
 assert.equal((await h.library.resolveVisual(h.ctx,{...base,createdAt:at(9*60_000)})).status,'pending','still inside the provider\'s own timeout');
 const stalled=await h.library.resolveVisual(h.ctx,{...base,createdAt:at(10*60_000+1000)});
 assert.equal(stalled.status,'failed');assert.equal(stalled.jobStatus,'interrupted');assert.equal(h.calls.length,0,'no retry');
}finally{h.close()}});

test('one unreadable image job is skipped and logged; the rest of the library still shows, each marked as the viewer\'s own or not (F-065, F-034)',async()=>{const h=await harness();const warned=[];const warn=console.warn;console.warn=(...a)=>warned.push(a.join(' '));try{
 for(let i=0;i<3;i++){const id='kept-'+i;await h.store.put(h.ctx.prefix+'visuals/'+id+'.json',JSON.stringify({id,src:'/api/assets/'+id,title:id,status:'ready',createdAt:new Date(1000+i).toISOString()}));await h.store.put(h.ctx.prefix+'images/'+id,'image')}
 const good=await h.pastJob('ready');await h.store.put(h.ctx.prefix+'images/'+good,'image');const bad=await h.pastJob('ready');
 await h.db.prepare('UPDATE image_jobs SET data=? WHERE id=?').bind('{not json',bad).run();
 const {visuals,warning}=await h.library.visualLibrary(h.ctx);
 assert.ok(visuals.some(v=>v.id===good),'the readable job still shows');assert.ok(!visuals.some(v=>v.id===bad),'the unreadable one is skipped');
 assert.equal(visuals.filter(v=>v.id.startsWith('kept-')).length,3);assert.match(warning,/could not be read/);
 assert.ok(warned.some(w=>w.includes('skipped an unreadable image job')&&w.includes(bad)),'and logged with its id');
 assert.ok(visuals.every(v=>v.mine===true),'everything here was made by the viewer');
}finally{console.warn=warn;h.close()}});
