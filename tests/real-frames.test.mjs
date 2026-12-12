import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import sharp from 'sharp';
import {parseFrameState,endpointBody,fetchFrame,storeFrame,interiorReady,INTERIOR_FROM_PANORAMA,INTERIOR_FIELDS,panoramaView,NOT_CONNECTED,viewLabel} from '../lib/studio-frame.ts';
import {studioFrameUrl} from '../lib/configurators.ts';
import {register} from 'node:module';
register('../scripts/verify/hooks.mjs',{parentURL:import.meta.url,data:{stubs:{}}});// resolves '@/' for the client adapter

// The configurator's real frame replaces every screenshot (docs/real-frames.md). The route's
// access, storage and secret checks run against the real handler in tests/accounts-access.test.mjs (V9).
const ROOT=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,ROOT),'utf8');
const walk=(dir,out=[])=>{for(const n of readdirSync(new URL(dir,ROOT))){const p=dir+'/'+n;if(statSync(new URL(p,ROOT)).isDirectory()){if(n!=='node_modules')walk(p,out)}else if(/\.(tsx?|mjs|js)$/.test(n))out.push(p)}return out};

test('no tab capture remains anywhere in the app: no getDisplayMedia, no live-capture, no capture connector',()=>{
 const files=['app','components','lib','hooks','public','integration'].filter(d=>existsSync(new URL(d,ROOT))).flatMap(d=>walk(d));
 assert.ok(files.length>100,'walked '+files.length);
 for(const f of files){const s=read(f);assert.doesNotMatch(s,/getDisplayMedia|setCaptureHandleConfig|CropTarget|live-capture|nmesis:capture/,f)}
 for(const gone of ['lib/live-capture.ts','lib/capture.ts','public/integration/nmesis-capture.js','integration/configurator-capture.js'])assert.ok(!existsSync(new URL(gone,ROOT)),gone);
});

test('the configurator\'s screenshot paths and their words are gone from the four tools; normal uploads stay',()=>{
 const tools=['app/key-visual/page.tsx','components/editor/lineup-capture.tsx','app/swap/page.tsx','components/editor/swap-parts.tsx','components/editor/storyboard-car.tsx'];
 for(const f of tools){
  const s=read(f);
  assert.doesNotMatch(s,/screenshot|Capture a browser tab|Capture browser tab|Capture a tab|share this tab|More ways to add the car|Paste the image|imageFromUrl|Drop, paste or upload a picture of the car|Drop, paste or upload a screenshot|Frame the car|Review your car reference|Crop out/i,f);
  assert.doesNotMatch(s,/clipboardImage\(e\.clipboardData\);if\(f(ile)?\)\{e\.preventDefault\(\);if\(!(busy|off)/,f+': no paste of a car picture');
 }
 // References and Uploads keep their normal photo uploads.
 assert.match(read('components/editor/reference-list.tsx'),/<DropZone /);
 assert.match(read('components/editor/kv-reference.tsx'),/<DropZone /);assert.match(read('app/key-visual/page.tsx'),/<KeyVisualReference /);
 assert.match(read('app/api/assets/route.ts'),/export async function POST/);
});

test('every tool\'s Use this view stores the configurator\'s frame and uses the stored file',()=>{
 const kv=read('app/key-visual/page.tsx'),line=read('components/editor/lineup-capture.tsx'),story=read('components/editor/storyboard-car.tsx'),swap=read('app/swap/page.tsx');
 // Key visual: Generate takes the frame itself (owner item 4, 2026-12-12: no Use this view); it becomes the chosen view (its stored address).
 assert.match(kv,/const shot=await a\.capture\(\)/);assert.match(kv,/src:shot\.url/);
 assert.doesNotMatch(kv,/<UseThisView |captureView/);// Live mode: the frame already taken while the configurator still shows it (sameState), else a new one (owner, 2026-12-06).
 assert.match(kv,/if\(mode==='live'\)\{const a=adapter\.current;if\(view\.frame&&view\.stateKey&&a\?\.sameState&&await a\.sameState\(view\.stateKey\)\)chosen=view;else\{chosen=await takeFrame\(\);setView\(chosen\)\}\}/);
 // Line-up, Story and Swap: the stored frame's id is the car view, uncropped.
 // Line-up also keeps the frame's reference with its view, so an expired file can be taken again before generating.
 assert.match(line,/onPatch\(\{views:\[\.\.\.views,\{id:shot\.id,label:shot\.view\|\|'Configurator view',\.\.\.shot\.frame\?\{frame:shot\.frame\}:\{\}\}\]\}\)/);
 assert.match(story,/onViews\(\[\.\.\.views,\{id:shot\.id,label:shot\.view\|\|'Configurator view'\}\],'Saving car views…'\)/);
 assert.match(swap,/setRefs\(prev=>\[\.\.\.prev,\{id:shot\.id,label:shot\.view\|\|'Configurator view'\}\]\)/);
 for(const s of [kv,line,story,swap])assert.match(s,/iframeConfigurator\(/);
 // The button says "Use this view".
 assert.match(read('components/editor/parts.tsx'),/>Use this view<\/Button>/);
});

test('the adapter asks the framed configurator for its view and sends that state to the frame route; anything else is ignored',async()=>{
 const {iframeConfigurator,FRAME_ROUTE}=await import('../components/editor/iframe-configurator.ts');
 const listeners=new Set(),win={addEventListener:(t,f)=>listeners.add(f),removeEventListener:(t,f)=>listeners.delete(f)};
 const posted=[],contentWindow={postMessage:(m,o)=>{posted.push([m,o]);queueMicrotask(()=>emit({source:contentWindow,origin:'https://configurator.test',data:{type:'studio:state',state:{brand:'demo',model:'suv',view:'exterior',frameIndex:3}}}))}};
 const emit=e=>listeners.forEach(f=>f(e));
 const sent=[];const fetchImpl=async(url,init)=>{sent.push([url,JSON.parse(init.body)]);return Response.json({id:'frame-1',url:'/api/assets/frame-1',width:1920,height:1080,view:'Exterior · frame 3',finish:''})};
 const a=iframeConfigurator(()=>({contentWindow}),()=>'https://configurator.test/demo/suv/',{fetchImpl,win});
 // A message from elsewhere (another origin, another window, another type) is never the state.
 emit({source:contentWindow,origin:'https://evil.test',data:{type:'studio:state',state:{brand:'x',model:'y',view:'exterior',frameIndex:1}}});
 emit({source:{},origin:'https://configurator.test',data:{type:'studio:state',state:{brand:'x',model:'y',view:'exterior',frameIndex:1}}});
 const shot=await a.capture();
 assert.deepEqual(posted,[[{type:'studio:getState'},'https://configurator.test']],'asked only the configurator\'s own origin');
 assert.equal(sent[0][0],FRAME_ROUTE);assert.deepEqual(sent[0][1],{state:{brand:'demo',model:'suv',view:'exterior',frameIndex:3}});
 assert.equal(shot.id,'frame-1');assert.equal(shot.url,'/api/assets/frame-1');
 a.dispose();assert.equal(listeners.size,0);
});

test('the adapter keeps the state a view was taken of, and says whether the configurator still shows it, sending nothing',async()=>{
 const {iframeConfigurator,stateKey}=await import('../components/editor/iframe-configurator.ts');
 const listeners=new Set(),win={addEventListener:(t,f)=>listeners.add(f),removeEventListener:(t,f)=>listeners.delete(f)};
 const BASE={brand:'demo',model:'suv',trim:'base',colour:'Demo_Grey',view:'exterior',frameIndex:3,frameCount:81};let now=BASE;
 const contentWindow={postMessage:()=>queueMicrotask(()=>listeners.forEach(f=>f({source:contentWindow,origin:'https://configurator.test',data:{type:'studio:state',state:now}})))};
 let fetched=0;const fetchImpl=async()=>{fetched++;return Response.json({id:'frame-1',url:'/api/assets/frame-1',view:'Exterior · frame 3',finish:''})};
 const a=iframeConfigurator(()=>({contentWindow}),()=>'https://configurator.test/demo/suv/',{fetchImpl,win});
 const shot=await a.capture();assert.equal(fetched,1);
 assert.equal(shot.stateKey,stateKey(now));
 // Unchanged, or only something that doesn't make the picture (a counter, a time): the same view.
 assert.equal(await a.sameState(shot.stateKey),true);
 now={...now,sequence:7,sentAt:123};assert.equal(await a.sameState(shot.stateKey),true);
 // The angle, the colour, the trim, the lighting or the interior's look angle changed: not the same view.
 for(const change of [{frameIndex:4},{colour:'Demo_Blue'},{trim:'sport'},{lighting:'Studio'},{view:'interior',yaw:10,pitch:0,hfov:75}]){now={...BASE,...change};assert.equal(await a.sameState(shot.stateKey),false,JSON.stringify(change))}
 assert.equal(fetched,1,'asking takes and counts nothing');
 a.dispose();assert.equal(await a.sameState(shot.stateKey),false,'a closed configurator is not the same view');
 // A configurator that says nothing is not the same view either.
 const quiet=iframeConfigurator(()=>({contentWindow:{postMessage(){}}}),()=>'https://configurator.test/x/',{fetchImpl,win});
 assert.equal(await quiet.sameState(shot.stateKey),false);quiet.dispose();
});

test('a configurator that sends no state is "not connected", and nothing is sent',async()=>{
 const {iframeConfigurator}=await import('../components/editor/iframe-configurator.ts');
 const listeners=new Set(),win={addEventListener:(t,f)=>listeners.add(f),removeEventListener:(t,f)=>listeners.delete(f)};
 let fetched=0;const a=iframeConfigurator(()=>({contentWindow:{postMessage(){}}}),()=>'https://configurator.test/x/',{fetchImpl:async()=>{fetched++;return Response.json({})},win});
 await assert.rejects(a.capture(),{message:NOT_CONNECTED});assert.equal(fetched,0);a.dispose();
});

test('the live frame is framed with ?studio=1 so the configurator says which view it is on',()=>{
 assert.equal(studioFrameUrl('https://configurator.example.com/demo/suv/'),'https://configurator.example.com/demo/suv/?studio=1');
 assert.equal(studioFrameUrl('https://configurator.example.com/demo/suv/?lang=en'),'https://configurator.example.com/demo/suv/?lang=en&studio=1');
 assert.match(read('components/editor/live-frame.tsx'),/<Frame url=\{studioFrameUrl\(address\)\}/);
});

test('the state is checked field by field; only the endpoint\'s fields are forwarded',()=>{
 const s=parseFrameState({brand:'demo',model:'suv',view:'Exterior',frameIndex:12,frameCount:81,colour:'Demo_Grey',trim:'base',lighting:'Outdoor',url:'https://x',token:'t'});
 assert.equal(s.view,'exterior');assert.equal(viewLabel(s),'Exterior · frame 12 of 81');
 assert.deepEqual(Object.keys(endpointBody(s).state).sort(),['brand','colour','frameCount','frameIndex','lighting','model','trim','view']);
 // studio:ready can come before the frames load, with frameCount 0: "not known yet", left out (the endpoint refuses 0).
 const early=parseFrameState({brand:'demo',model:'suv',view:'exterior',frameIndex:1,frameCount:0});
 assert.equal(early.frameCount,undefined);assert.ok(!('frameCount' in endpointBody(early).state));assert.equal(viewLabel(early),'Exterior · frame 1');
 assert.throws(()=>parseFrameState({brand:'demo',model:'suv',view:'exterior',frameIndex:1,frameCount:-1}));
 for(const bad of [null,[],{},{brand:'demo',model:'suv',view:'side',frameIndex:1},{brand:'de mo',model:'suv',view:'exterior',frameIndex:1},{brand:'demo',model:'suv',view:'exterior',frameIndex:0},{brand:'demo',model:'suv',view:'exterior',frameIndex:1.5},{brand:'demo',model:'suv',view:'exterior',frameIndex:1,colour:'<script>'},{brand:'demo',model:'suv',view:'daynight',frameIndex:1,variant:'dusk'}])
  assert.throws(()=>parseFrameState(bad),undefined,JSON.stringify(bad));
});

test('fetchFrame: the secret only in the request header; refusals are plain sentences that never carry it',async()=>{
 const SECRET='z'.repeat(40),logs=[];const log=(m,d)=>logs.push(m+JSON.stringify(d));
 const state=parseFrameState({brand:'demo',model:'suv',view:'exterior',frameIndex:1});
 const png=await sharp({create:{width:64,height:32,channels:3,background:'#123456'}}).png().toBuffer();
 let headers;const ok=await fetchFrame({origin:'https://c.test',secret:SECRET,state,log,fetchImpl:async(u,i)=>{headers=new Headers(i.headers);assert.equal(i.redirect,'error');assert.ok(i.signal);return new Response(png,{headers:{'content-type':'image/png','x-frame-size':'64x32','x-frame-source':'master'}})}});
 assert.equal(headers.get('authorization'),'Bearer '+SECRET);assert.deepEqual([ok.width,ok.height,ok.source],[64,32,'master']);
 for(const [status,re] of [[401,/isn’t connected/],[503,/isn’t connected/],[404,/no frame for this view/],[422,/interior view/],[429,/Too many/],[500,/didn’t send/]]){
  await assert.rejects(fetchFrame({origin:'https://c.test',secret:SECRET,state,log,fetchImpl:async()=>new Response(JSON.stringify({error:'folder X '+SECRET}),{status})}),e=>{assert.match(e.message,re);assert.ok(!e.message.includes(SECRET));return true});
 }
 await assert.rejects(fetchFrame({origin:'https://c.test',secret:SECRET,state,log,fetchImpl:async()=>new Response(png,{headers:{'content-type':'image/png','x-frame-size':'65x32'}})}),/another size/);
 await assert.rejects(fetchFrame({origin:'https://c.test',secret:SECRET,state,log,fetchImpl:async()=>new Response('<html>',{headers:{'content-type':'text/html'}})}),/isn’t a picture/);
 for(const l of logs)assert.ok(!l.includes(SECRET),l);
});

test('a stored frame keeps its own pixel size: a master PNG byte for byte, a web AVIF as a lossless PNG',async()=>{
 const kept=new Map(),store={put:async(k,v,o)=>{kept.set(k,{v,type:o?.httpMetadata?.contentType})}};
 const reference={brand:'demo',model:'suv',view:'exterior',frameIndex:12};
 const png=await sharp({create:{width:300,height:200,channels:3,background:'#abcdef'}}).png().toBuffer();
 const a=await storeFrame(store,'orgs/o/users/u/',{bytes:png,contentType:'image/png',width:300,height:200},{reference});
 assert.ok(kept.get('frames/orgs/o/users/u/originals/'+a.id).v.equals(png));
 const avif=await sharp({create:{width:320,height:180,channels:3,background:'#fedcba'}}).avif().toBuffer();
 const b=await storeFrame(store,'orgs/o/users/u/',{bytes:avif,contentType:'image/avif',width:320,height:180},{reference});
 for(const k of ['originals/','images/']){const f=kept.get('frames/orgs/o/users/u/'+k+b.id);const m=await sharp(f.v).metadata();assert.deepEqual([m.width,m.height,f.type],[320,180,'image/png'],k)}
});

test('the interior is not guessed: its switch is off, and it needs the configurator\'s view fields',async()=>{
 assert.equal(INTERIOR_FROM_PANORAMA,false,'stays off until the configurator sends these fields');
 assert.deepEqual([...INTERIOR_FIELDS],['scene','yaw','pitch','hfov','viewWidth','viewHeight']);
 const full=parseFrameState({brand:'demo',model:'suv',view:'interior',frameIndex:1,scene:'FrontSeat',yaw:30,pitch:-10,hfov:90,viewWidth:1600,viewHeight:900});
 assert.equal(interiorReady(full),false,'off by default');assert.equal(interiorReady(full,true),true);
 assert.equal(interiorReady(parseFrameState({brand:'demo',model:'suv',view:'interior',frameIndex:1,yaw:30}),true),false,'missing fields: not guessed');
 // The projection behind the switch: the view straight ahead of the panorama's centre is its middle.
 const w=360,h=180,raw=Buffer.alloc(w*h*3);for(let y=0;y<h;y++)for(let x=0;x<w;x++){raw[(y*w+x)*3]=x<w/2?255:0;raw[(y*w+x)*3+2]=x<w/2?0:255}
 const pano=await sharp(raw,{raw:{width:w,height:h,channels:3}}).png().toBuffer();
 const v=await panoramaView(pano,{yaw:0,pitch:0,hfov:60,width:160,height:90});
 assert.deepEqual([v.width,v.height],[160,90]);
 const px=(await sharp(v.bytes).raw().toBuffer());const at=(x,y)=>[px[(y*160+x)*3],px[(y*160+x)*3+2]];
 assert.deepEqual(at(10,45),[255,0],'left of centre is the left half');assert.deepEqual(at(150,45),[0,255],'right of centre is the right half');
 const right=await panoramaView(pano,{yaw:90,pitch:0,hfov:60,width:160,height:90});
 const pr=await sharp(right.bytes).raw().toBuffer();assert.deepEqual([pr[(45*160+80)*3],pr[(45*160+80)*3+2]],[0,255],'yaw 90 looks right');
});
