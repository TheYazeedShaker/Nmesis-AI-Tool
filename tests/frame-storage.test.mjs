// Frame limits and frame storage (owner, 2026-12-03), against the real route handlers:
// POST /api/frames/current, GET /api/assets/<id> and POST /api/generate. Stand-ins replace only the
// verified session and company list (tests/support/stub-context.mjs runs the real resolveContext),
// Postgres (in-memory SQLite built from the migrations), S3 (the local stand-in) and the outside
// servers: the configurator's frame endpoint and OpenAI's image edit, each answered and counted here.
//   - the limits: per company per day (the plan's value, else the defaults), 429 with the sentence
//     before the configurator is asked; staff inside a client count against the client; staff in
//     Nmesis's own workspace are not limited;
//   - the storage: a frame under frames/<prefix>…, its reference in the answer, on the file and on
//     the generation that used it; a gone file taken again from the reference through the same
//     route (and its limits), at its own id; a car or colour no longer there said in words.
import {test,before,after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
import {state,sqliteDatabase,memoryDirectory} from './support/state.mjs';
import {startS3} from '../scripts/verify/s3-standin.mjs';
register('../scripts/verify/hooks.mjs',{parentURL:import.meta.url,data:{stubs:{
 '@/lib/studio-context':new URL('./support/stub-context.mjs',import.meta.url).href,
 '@/lib/portable/database':new URL('./support/stub-database.mjs',import.meta.url).href,
 '@/lib/accounts/directory':new URL('./support/stub-directory.mjs',import.meta.url).href,
 'next/headers':new URL('./support/stub-headers.mjs',import.meta.url).href,
}}});
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ORG_A=id(0xa),ORG_B=id(0xb),ORG_N=id(0x1);
const A1={id:id(0xa1),email:'a1@example.test'},B1={id:id(0xb1),email:'b1@example.test'};
// Staff (with the six-digit code) who also work inside client A as a creator.
const T={id:id(0x71),email:'staff@example.test',aal:'aal2'};
const prefix=(org,user)=>`orgs/${org}/users/${user.id}/`;
const plan=(planId,features={})=>({legacy:false,status:'active',planId,planName:planId[0].toUpperCase()+planId.slice(1),endsOn:null,features:{'studio.enabled':true,'studio.key_visuals':true,'studio.lineups':true,'studio.max_output':'4k',...features}});
const car=(brand,model)=>({brandId:brand,modelId:model,brandName:'Demo '+brand,modelName:'Model '+model,path:`/${brand}/${model}/`,template:'capture'});
const ORIGIN='http://studio.test',CFG='https://configurator.test',SECRET='frame-secret-'+'t'.repeat(32);
const FRAME_URL=CFG+'/api/studio/frame';
let s3,store,routes={},sharp,framePng,answerFrame=null;const asked=[],openai=[];const realFetch=globalThis.fetch;
// Company A: Growth with its own allowance of 2 a day (as the owner would set `studio.frames_per_day` for a test company).
const A_PLAN=plan('growth',{'studio.frames_per_day':2}),B_PLAN=plan('enterprise');
const cars={[ORG_A]:[car('alpha','one'),car('alpha','two')],[ORG_B]:[car('beta','one')]};
before(async()=>{
 s3=await startS3();sharp=(await import('sharp')).default;
 framePng=await sharp({create:{width:64,height:36,channels:3,background:'#335577'}}).png().toBuffer();
 const edited=await sharp({create:{width:64,height:36,channels:3,background:'#775533'}}).png().toBuffer();
 Object.assign(process.env,{S3_REGION:'eu-central-1',S3_BUCKET:'studio-test',S3_ENDPOINT:s3.url,S3_FORCE_PATH_STYLE:'true',S3_ACCESS_KEY_ID:'local',S3_SECRET_ACCESS_KEY:'local-secret',KEY_ENCRYPTION_SECRET:'5e'.repeat(32),OPENAI_API_KEY:'nmesis-openai-test-key',STUDIO_FRAME_SECRET:SECRET,CONFIGURATOR_API_ORIGIN:CFG,CONFIGURATOR_ORIGIN:CFG});
 globalThis.fetch=async(url,init)=>{
  const u=String(url instanceof Request?url.url:url);
  if(u.startsWith(s3.url))return realFetch(url,init);
  if(u===FRAME_URL){asked.push(JSON.parse(init.body).state);if(answerFrame)return answerFrame();return new Response(framePng,{headers:{'content-type':'image/png','x-frame-source':'master','x-frame-size':'64x36'}})}
  if(u==='https://api.openai.com/v1/images/edits'){openai.push(u);return Response.json({data:[{b64_json:edited.toString('base64')}]})}
  throw new Error('Unexpected outside call '+u);
 };
 state.db=sqliteDatabase();
 for(const org of [ORG_A,ORG_B])state.db.ledger.allowance(org,100000,new Date().toISOString().slice(0,10));
 state.directory=memoryDirectory({
  orgs:[{id:ORG_A,name:'Company A',kind:'client'},{id:ORG_B,name:'Company B',kind:'client'},{id:ORG_N,name:'Nmesis',kind:'internal'}],
  members:[{userId:A1.id,orgId:ORG_A,role:'owner',status:'active'},{userId:B1.id,orgId:ORG_B,role:'owner',status:'active'},{userId:T.id,orgId:ORG_A,role:'creator',status:'active'}],
  staff:{[T.id]:'ops'},
  // Nmesis's own workspace carries an allowance of 1 on purpose: staff there are still not limited.
  entitlements:{[ORG_A]:A_PLAN,[ORG_B]:B_PLAN,[ORG_N]:{legacy:true,status:null,planId:null,planName:null,endsOn:null,features:{'studio.frames_per_day':1}}},
  cars,allCars:[...cars[ORG_A],...cars[ORG_B]],
 });
 for(const p of ['app/api/frames/current/route.ts','app/api/assets/[id]/route.ts','app/api/assets/[id]/original/route.ts','app/api/generate/route.ts'])routes[p]=await import('@/'+p);
 store=(await import('@/lib/portable/storage.ts')).getStorage();
 await store.put(prefix(ORG_A,A1)+'images/mood-000001',framePng,{httpMetadata:{contentType:'image/png'}});
});
after(()=>{globalThis.fetch=realFetch;s3?.server.closeAllConnections();s3?.server.close()});
beforeEach(()=>{state.db.raw.exec('DELETE FROM frame_counts; DELETE FROM frame_views');asked.length=0;openai.length=0;answerFrame=null});
function as(user,chosenOrg=null){state.user=user;state.chosenOrg=chosenOrg;state.chosenBrand=null}
async function call(method,path,file,{body,params}={}){
 const headers={origin:ORIGIN};if(body!==undefined)headers['content-type']='application/json';
 const response=await routes[file][method](new Request(ORIGIN+path,{method,headers,redirect:'manual',...body!==undefined?{body:JSON.stringify(body)}:{}}),params?{params:Promise.resolve(params)}:undefined);
 const text=await response.text();let parsed=null;try{parsed=JSON.parse(text)}catch{parsed=text}
 return {status:response.status,body:parsed,text,location:response.headers.get('location')};
}
const view=(over={})=>({brand:'alpha',model:'one',trim:'base',colour:'Demo_Grey',lighting:'Outdoor',view:'exterior',frameIndex:12,frameCount:81,...over});
const take=(body)=>call('POST','/api/frames/current','app/api/frames/current/route.ts',{body});
const used=org=>Number(state.db.raw.prepare('SELECT COALESCE(SUM(used),0) AS n FROM frame_counts WHERE org_id=?').get(org).n);
const DAY_A='Your company has used today’s 2 views from the configurator. More tomorrow, or ask Nmesis to raise it.';
const viewsTaken=org=>Number(state.db.raw.prepare('SELECT COUNT(*) AS n FROM frame_views WHERE org_id=?').get(org).n);

test('a frame is kept under its own prefix, frames/<prefix>…, with its reference; uploads and generated work are not there',async()=>{
 const {FRAME_ID,frameKey}=await import('@/lib/frame-store.ts');
 const {decodeReference}=await import('@/lib/frame-store.ts');
 as(A1);
 const r=await take({state:{...view(),extra:'dropped'}});
 assert.equal(r.status,200,r.text);
 assert.match(r.body.id,FRAME_ID);assert.equal(r.body.url,'/api/assets/'+r.body.id);
 assert.deepEqual(r.body.reference,view(),'the reference: brand, model, trim, colour, lighting, view and frame');
 const pA=prefix(ORG_A,A1);
 assert.equal(frameKey(pA,r.body.id),'frames/'+pA+'images/'+r.body.id);
 for(const kind of ['images','originals']){
  const key=frameKey(pA,r.body.id,kind),head=await store.head(key);
  assert.ok(head,key);assert.deepEqual(decodeReference(head.customMetadata.frame),view(),'the reference is kept with the file: '+kind);
  assert.equal(head.customMetadata.size,'64x36');
  assert.equal(await store.head(pA+kind+'/'+r.body.id),null,'nothing under the person’s own '+kind+'/');
 }
 // The picture route finds it there; ?original gives the lossless file; another company never does.
 const got=await call('GET','/api/assets/'+r.body.id,'app/api/assets/[id]/route.ts',{params:{id:r.body.id}});
 assert.equal(got.status,307);assert.ok(decodeURIComponent(got.location).includes('frames/'+pA+'images/'+r.body.id),got.location);
 const original=await call('GET','/api/assets/'+r.body.id+'?original=1','app/api/assets/[id]/route.ts',{params:{id:r.body.id}});
 assert.equal(original.status,307);assert.ok(decodeURIComponent(original.location).includes('frames/'+pA+'originals/'+r.body.id),original.location);
 as(B1);
 const other=await call('GET','/api/assets/'+r.body.id,'app/api/assets/[id]/route.ts',{params:{id:r.body.id}});
 assert.equal(other.status,404);assert.equal(other.location,null);
 // A frame's small thumbnail (a swap's or a story's first picture in the library) is read from the frame's own file,
 // and kept with the person's thumbnails, so it outlives the frame file.
 as(A1);
 const thumb=await call('GET','/api/assets/'+r.body.id+'?thumb=1','app/api/assets/[id]/route.ts',{params:{id:r.body.id}});
 assert.equal(thumb.status,307);assert.ok(decodeURIComponent(thumb.location).includes(pA+'thumbs/'+r.body.id+'.webp'),thumb.location);
 assert.ok(await store.head(pA+'thumbs/'+r.body.id+'.webp'));
 // A frame's original is the server's own: an upload can't be written beside it, nor under the person's originals/.
 const upload=await routes['app/api/assets/[id]/original/route.ts'].PUT(new Request(ORIGIN+'/api/assets/'+r.body.id+'/original',{method:'PUT',headers:{origin:ORIGIN,'content-type':'image/png','content-length':String(framePng.length)},body:framePng}),{params:Promise.resolve({id:r.body.id})});
 assert.equal(upload.status,404);
 assert.equal(await store.head(pA+'originals/'+r.body.id),null);
});

test('per company per day: the plan’s allowance (2 here), then 429 with the sentence, before the configurator is asked',async()=>{
 as(A1);
 for(let i=0;i<2;i++)assert.equal((await take({state:view({frameIndex:10+i})})).status,200);
 assert.equal(asked.length,2);assert.equal(used(ORG_A),2);
 const r=await take({state:view()});
 assert.equal(r.status,429);assert.equal(r.body.error,DAY_A);
 assert.equal(asked.length,2,'the configurator was not asked for the refused view');
 assert.equal(used(ORG_A),2,'and nothing was counted for it');
 // The other company (Enterprise, its default 1,000) is not touched by company A's count.
 as(B1);assert.equal((await take({state:view({brand:'beta',model:'one'})})).status,200);
 assert.equal(used(ORG_B),1);
});

test('the day counts distinct views: with an allowance of 1, Use this view, then the same angle again, both work; a different angle is refused',async()=>{
 const was=A_PLAN.features['studio.frames_per_day'];A_PLAN.features['studio.frames_per_day']=1;
 const DAY_1='Your company has used today’s 1 view from the configurator. More tomorrow, or ask Nmesis to raise it.';
 try{
  as(A1);
  const first=await take({state:view({frameIndex:60})});assert.equal(first.status,200,first.text);
  assert.equal(used(ORG_A),1);assert.equal(viewsTaken(ORG_A),1);
  // The same angle again (Use this view again, or a page that took it again): free for the day, a new file each time.
  for(let i=0;i<2;i++){const again=await take({state:view({frameIndex:60})});assert.equal(again.status,200,again.text);assert.notEqual(again.body.id,first.body.id)}
  assert.equal(asked.length,3,'the configurator is asked each time (the minute counts every request)');
  assert.equal(used(ORG_A),1,'the day counts the view once');assert.equal(viewsTaken(ORG_A),1);
  // Another person in the same company, same angle: the company's view, free too.
  as(T,ORG_A);assert.equal((await take({state:view({frameIndex:60})})).status,200);assert.equal(used(ORG_A),1);
  // A different angle (or colour): a new view, refused with the sentence, before the configurator is asked.
  as(A1);
  for(const other of [view({frameIndex:61}),view({colour:'Demo_Blue',frameIndex:60})]){
   const r=await take({state:other});assert.equal(r.status,429);assert.equal(r.body.error,DAY_1);
  }
  assert.equal(asked.length,4,'not asked for the refused views');assert.equal(used(ORG_A),1);
  // And the first angle still works after the refusals.
  assert.equal((await take({state:view({frameIndex:60})})).status,200);assert.equal(used(ORG_A),1);
 }finally{A_PLAN.features['studio.frames_per_day']=was}
});

test('an allowance of 0 refuses the day’s first view, before the configurator is asked',async()=>{
 const was=A_PLAN.features['studio.frames_per_day'];A_PLAN.features['studio.frames_per_day']=0;
 try{
  as(A1);const r=await take({state:view()});
  assert.equal(r.status,429);assert.equal(r.body.error,'Your company has used today’s 0 views from the configurator. More tomorrow, or ask Nmesis to raise it.');
  assert.equal(asked.length,0);assert.equal(used(ORG_A),0);assert.equal(viewsTaken(ORG_A),0);
 }finally{A_PLAN.features['studio.frames_per_day']=was}
});

test('the car check comes first: a car the company doesn’t have is 404 and uses nothing',async()=>{
 as(A1);
 const r=await take({state:view({brand:'beta'})});
 assert.equal(r.status,404);assert.equal(asked.length,0);assert.equal(used(ORG_A),0);
});

test('a view the configurator didn’t send goes back to the day',async()=>{
 as(A1);
 answerFrame=()=>new Response('{}',{status:404});
 assert.equal((await take({state:view()})).status,422);
 answerFrame=()=>new Response('{}',{status:500});
 assert.equal((await take({state:view()})).status,502);
 assert.equal(asked.length,2);assert.equal(used(ORG_A),0,'neither counts against the day');
 assert.equal(viewsTaken(ORG_A),0,'nor is recorded as taken today');
});

test('staff working inside a client count against that client; staff in their own workspace are not limited',async()=>{
 as(T,ORG_A);
 for(let i=0;i<2;i++)assert.equal((await take({state:view({frameIndex:20+i})})).status,200);
 const r=await take({state:view()});assert.equal(r.status,429);assert.equal(r.body.error,DAY_A);
 // The client's own people see the same count: it is the company's, not the person's.
 as(A1);assert.equal((await take({state:view()})).status,429);
 assert.equal(used(ORG_A),2);
 // Nmesis's own workspace: unlimited, even with an allowance of 1 written on it.
 as(T,ORG_N);
 for(let i=0;i<4;i++){const s=await take({state:view({brand:'beta',model:'one',frameIndex:30+i})});assert.equal(s.status,200,s.text)}
 assert.equal(used(ORG_N),4,'counted for the record, never refused');
 assert.equal(used(ORG_A),2,'and none of it went to the client');
});

test('every generation that used a frame keeps the frame’s reference, not only its key',async()=>{
 as(A1);
 const frame=await take({state:view()});assert.equal(frame.status,200);
 const vid='visual-frame-0001';
 const g=await call('POST','/api/generate','app/api/generate/route.ts',{body:{id:vid,sourceId:frame.body.id,moodId:'mood-000001',brief:'A premium key visual of the car at dusk',size:'1536x864',provider:'openai'}});
 assert.equal(g.status,200,g.text);assert.equal(openai.length,1);
 assert.deepEqual(g.body.visual.frames,[{id:frame.body.id,reference:view()}]);
 const saved=await (await store.get(prefix(ORG_A,A1)+'visuals/'+vid+'.json')).json();
 assert.deepEqual(saved.frames,[{id:frame.body.id,reference:view()}],'kept on the saved generation');
 assert.equal(saved.sourceId,frame.body.id);
});

test('a frame file that is gone is taken again from its reference through the same route, counted, at its own id; regenerate works again',async()=>{
 const {frameKey}=await import('@/lib/frame-store.ts');
 const {restoreFrames}=await import('@/components/editor/iframe-configurator.ts');
 as(A1);const pA=prefix(ORG_A,A1);
 const frame=await take({state:view({frameIndex:44})});assert.equal(frame.status,200);
 const vid='visual-frame-0002';
 const first=await call('POST','/api/generate','app/api/generate/route.ts',{body:{id:vid,sourceId:frame.body.id,moodId:'mood-000001',brief:'A premium key visual of the car at dusk',size:'1536x864',provider:'openai'}});
 assert.equal(first.status,200,first.text);
 // The bucket's rule expires the frame's files.
 for(const kind of ['images','originals'])await store.delete(frameKey(pA,frame.body.id,kind));
 const regenerate=()=>call('POST','/api/generate','app/api/generate/route.ts',{body:{id:'visual-frame-'+Math.random().toString(36).slice(2,8)+'0',sourceId:first.body.visual.sourceId,moodId:'mood-000001',parentId:vid,brief:'A premium key visual of the car at dusk',size:'1536x864',provider:'openai'}});
 const without=await regenerate();assert.equal(without.status,400,'without the file, the generation can’t run');
 // The page's helper, wired to the real route (as the browser would send it).
 const viaRoute=(url,init)=>routes['app/api/frames/current/route.ts'].POST(new Request(ORIGIN+url,{...init,headers:{...init.headers,origin:ORIGIN}}));
 // Files expire after days, so a frame is taken again on a later day: today's record doesn't hold its view.
 state.db.raw.exec('DELETE FROM frame_views');
 asked.length=0;const before=used(ORG_A);
 await restoreFrames(first.body.visual.frames,viaRoute);
 assert.equal(asked.length,1,'the configurator was asked once');
 assert.deepEqual(asked[0],{brand:'alpha',model:'one',trim:'base',colour:'Demo_Grey',lighting:'Outdoor',view:'exterior',frameIndex:44,frameCount:81},'for exactly the frame of the reference');
 assert.equal(used(ORG_A),before+1,'counted against the company like any view');
 assert.equal(viewsTaken(ORG_A),1,'and recorded as taken today');
 assert.ok(await store.head(frameKey(pA,frame.body.id)),'back at its own id');
 const again=await regenerate();assert.equal(again.status,200,again.text);
 // A file that is there is answered as it is: nothing asked, nothing counted.
 await restoreFrames(first.body.visual.frames,viaRoute);
 const kept=await take({state:view({frameIndex:44}),restore:frame.body.id});
 assert.equal(kept.status,200);assert.equal(kept.body.source,'kept');assert.equal(kept.body.id,frame.body.id);
 assert.equal(asked.length,1);assert.equal(used(ORG_A),before+1);
 // Gone again the same day: that view was taken today, so taking it again is free for the day.
 for(const kind of ['images','originals'])await store.delete(frameKey(pA,frame.body.id,kind));
 await restoreFrames(first.body.visual.frames,viaRoute);
 assert.equal(asked.length,2,'the configurator is asked again');assert.equal(used(ORG_A),before+1,'and nothing more is counted');
 assert.ok(await store.head(frameKey(pA,frame.body.id)));
 // Restoring is for frame ids only.
 assert.equal((await take({state:view(),restore:'mood-000001'})).status,400);
});

test('taking a gone frame again: a car no longer in the Studio, or a colour no longer in the configurator, is said in words',async()=>{
 const {frameKey}=await import('@/lib/frame-store.ts');
 const {CAR_GONE,FINISH_GONE}=await import('@/lib/frame-words.ts');
 const {restoreFrames}=await import('@/components/editor/iframe-configurator.ts');
 as(A1);const pA=prefix(ORG_A,A1);
 const frame=await take({state:view({model:'two'})});assert.equal(frame.status,200);
 await store.delete(frameKey(pA,frame.body.id));
 // The car leaves the company's list.
 const kept=cars[ORG_A];cars[ORG_A]=kept.filter(c=>c.modelId!=='two');
 try{
  asked.length=0;const before=used(ORG_A);
  const r=await take({state:frame.body.reference,restore:frame.body.id});
  assert.equal(r.status,404);assert.equal(r.body.error,CAR_GONE);
  assert.equal(asked.length,0,'nothing asked');assert.equal(used(ORG_A),before,'nothing counted');
  const viaRoute=(url,init)=>routes['app/api/frames/current/route.ts'].POST(new Request(ORIGIN+url,{...init,headers:{...init.headers,origin:ORIGIN}}));
  await assert.rejects(restoreFrames([{id:frame.body.id,reference:frame.body.reference}],viaRoute),new RegExp(CAR_GONE.slice(0,40)));
 }finally{cars[ORG_A]=kept}
 // The car is back but the configurator no longer has that colour: it answers that it has no such frame.
 answerFrame=()=>new Response('{}',{status:404});
 const before=used(ORG_A);
 const r=await take({state:{...frame.body.reference,colour:'Retired_Blue'},restore:frame.body.id});
 assert.equal(r.status,422);assert.equal(r.body.error,FINISH_GONE);
 assert.equal(used(ORG_A),before,'the view went back to the day');
});
