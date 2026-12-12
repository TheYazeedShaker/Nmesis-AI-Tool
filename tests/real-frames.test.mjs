import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import sharp from 'sharp';
import {parseFrameState,endpointBody,fetchFrame,storeFrame,interiorReady,interiorSize,INTERIOR_FIELDS,INTERIOR_NOT_YET,panoramaView,NOT_CONNECTED,viewLabel} from '../lib/studio-frame.ts';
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

test('the interior: its view fields are checked and spelled one way; without them it is not guessed',async()=>{
 assert.deepEqual([...INTERIOR_FIELDS],['scene','yaw','pitch','hfov','viewWidth','viewHeight']);
 const full=parseFrameState({brand:'demo',model:'suv',view:'interior',scene:'front_seat',yaw:30.123,pitch:-10,hfov:90,viewWidth:1600,viewHeight:900});
 assert.equal(interiorReady(full),true);
 assert.equal(full.frameIndex,1,'no frame of a sequence on the interior: frame 1');
 assert.equal(full.yaw,30.12,'two decimals: the same view is the same reference');
 assert.equal(viewLabel(full),'Interior · front seat');
 assert.equal(viewLabel(parseFrameState({brand:'demo',model:'suv',view:'interior',scene:'RearSeat'})),'Interior · rear seat');
 assert.equal(viewLabel(parseFrameState({brand:'demo',model:'suv',view:'interior',scene:'Demo_Grey__Demo_Grey__FrontSeat'})),'Interior · demo grey front seat');
 // Yaw in [-180, 180): a viewer that reports 270 or -190 is looking where -90 or 170 is.
 for(const [raw,want] of [[270,-90],[-190,170],[180,-180],[-180,-180],[359.999,0],[-0.001,0]])assert.equal(parseFrameState({brand:'demo',model:'suv',view:'interior',yaw:raw}).yaw,want,String(raw));
 // Only the scene goes to the configurator's endpoint (it answers the panorama); the look angle stays in the Studio.
 assert.deepEqual(endpointBody(full).state,{brand:'demo',model:'suv',view:'interior',frameIndex:1,scene:'front_seat'});
 assert.ok(!('scene' in endpointBody(parseFrameState({brand:'demo',model:'suv',view:'exterior',frameIndex:3,scene:'x'})).state),'only on the interior');
 // Missing fields: not guessed (the route answers INTERIOR_NOT_YET before anything is asked).
 for(const k of INTERIOR_FIELDS){const s={...full};delete s[k];assert.equal(interiorReady(s),false,k)}
 assert.equal(interiorReady({...full,view:'exterior'}),false);
 assert.match(INTERIOR_NOT_YET,/interior view isn’t connected/);
 for(const bad of [{yaw:'30'},{yaw:400},{pitch:91},{hfov:0},{hfov:180},{viewWidth:0},{viewWidth:1.5},{viewWidth:5000,viewHeight:1000},{viewWidth:200,viewHeight:1000},{scene:'../x'},{yaw:Number.NaN}])
  assert.throws(()=>parseFrameState({brand:'demo',model:'suv',view:'interior',scene:'a',yaw:0,pitch:0,hfov:90,viewWidth:1600,viewHeight:900,...bad}),undefined,JSON.stringify(bad));
});

test('the interior picture: the visible aspect, at the panorama\'s own detail, long side 1920 where it allows',()=>{
 // 8192 wide at 90°: 2608 px of detail across the view; kept as is, at the visible aspect.
 assert.deepEqual(interiorSize(8192,{hfov:90,width:1600,height:900}),{width:2608,height:1467});
 // Less detail than 1920 but more than half of it: 1920 (no more than twice the panorama's detail).
 assert.deepEqual(interiorSize(4096,{hfov:90,width:1600,height:900}),{width:1920,height:1080});
 // Portrait views keep their aspect too; the long side is the height.
 assert.deepEqual(interiorSize(4096,{hfov:60,width:900,height:1600}),{width:1080,height:1920});
 // Very little detail: never under 1024; very much: never over 3840.
 assert.deepEqual(interiorSize(1024,{hfov:60,width:1000,height:1000}),{width:1024,height:1024});
 assert.deepEqual(interiorSize(16384,{hfov:120,width:1920,height:1080}),{width:3840,height:2160});
});

// A panorama with marks at known directions (longitude, latitude in degrees; longitude 0 is the centre column, positive to the right).
async function panorama(w,marks,background=[40,40,40]){
 const raw=Buffer.alloc(w*(w/2)*3);
 for(let y=0;y<w/2;y++)for(let x=0;x<w;x++){
  const lon=((x+.5)/w-.5)*360,lat=(.5-(y+.5)/(w/2))*180;
  let c=background;for(const m of marks)if(Math.abs(lat-m.lat)<=m.r&&Math.abs(((lon-m.lon+540)%360)-180)<=m.r/Math.max(.2,Math.cos(lat*Math.PI/180)))c=m.c;
  raw.set(c,(y*w+x)*3);
 }
 return sharp(raw,{raw:{width:w,height:w/2,channels:3}}).png().toBuffer();
}
// Where a direction lands in the view, worked out the other way round (undo the yaw, then the pitch, then project).
function onScreen(lon,lat,{yaw,pitch,hfov},W,H){
 const r=Math.PI/180,dx=Math.cos(lat*r)*Math.sin(lon*r),dy=Math.sin(lat*r),dz=Math.cos(lat*r)*Math.cos(lon*r);
 const x=dx*Math.cos(yaw*r)-dz*Math.sin(yaw*r),z=dx*Math.sin(yaw*r)+dz*Math.cos(yaw*r);
 const y2=dy*Math.cos(pitch*r)-z*Math.sin(pitch*r),z2=dy*Math.sin(pitch*r)+z*Math.cos(pitch*r);
 const tx=Math.tan(hfov*r/2),ty=tx*H/W;
 return [Math.floor((x/z2/tx+1)/2*W),Math.floor((1-y2/z2/ty)/2*H)];
}
const RED=[230,20,20],GREEN=[20,230,20],BLUE=[20,20,230],YELLOW=[230,230,20];
const pixel=async(view,x,y)=>{const px=await sharp(view.bytes).raw().toBuffer();const o=(y*view.width+x)*3;return [px[o],px[o+1],px[o+2]]};
const near=(got,want,msg)=>assert.ok(got.every((v,i)=>Math.abs(v-want[i])<=40),msg+': '+got+' vs '+want);

test('the projection draws the viewer\'s view: yaw turns right, pitch looks up, the field of view and its vertical from the aspect',async()=>{
 const pano=await panorama(1440,[{lon:0,lat:0,r:3,c:RED},{lon:60,lat:0,r:3,c:GREEN},{lon:0,lat:30,r:3,c:BLUE},{lon:75,lat:25,r:3,c:YELLOW}]);
 // Straight ahead: the panorama's centre is the view's centre.
 const ahead={yaw:0,pitch:0,hfov:90};const a=await panoramaView(pano,{...ahead,width:1600,height:900});
 assert.deepEqual([a.width,a.height],[1024,576]);
 near(await pixel(a,a.width/2,a.height/2),RED,'centre');
 // Yaw +60 looks at the mark 60° to the right; pitch +30 looks at the mark 30° up.
 const right=await panoramaView(pano,{yaw:60,pitch:0,hfov:90,width:1600,height:900});near(await pixel(right,512,288),GREEN,'yaw +60');
 const up=await panoramaView(pano,{yaw:0,pitch:30,hfov:90,width:1600,height:900});near(await pixel(up,512,288),BLUE,'pitch +30');
 // Off-centre marks land where a viewer would draw them, with yaw and pitch together (the vertical field from the aspect).
 let checked=0;
 for(const view of [{yaw:40,pitch:15,hfov:100},{yaw:70,pitch:-5,hfov:75},{yaw:0,pitch:10,hfov:90}]){
  const v=await panoramaView(pano,{...view,width:1600,height:900});
  for(const [lon,lat,c] of [[75,25,YELLOW],[60,0,GREEN],[0,30,BLUE]]){
   const [x,y]=onScreen(lon,lat,view,v.width,v.height);
   if(x>4&&y>4&&x<v.width-4&&y<v.height-4){near(await pixel(v,x,y),c,JSON.stringify({view,lon,lat}));checked++}
  }
 }
 assert.ok(checked>=5,'marks checked off centre: '+checked);
 // The edges of the view are hfov/2 to each side: the mark at 60° sits just inside a 130° view, outside a 110° one.
 const wide=await panoramaView(pano,{yaw:0,pitch:0,hfov:130,width:1600,height:900});
 const [gx,gy]=onScreen(60,0,{yaw:0,pitch:0,hfov:130},wide.width,wide.height);
 assert.ok(gx>wide.width*0.85&&gx<wide.width,'near the right edge: '+gx);near(await pixel(wide,gx,gy),GREEN,'at 130°');
});

test('the projection crosses the seam at ±180° cleanly, and refuses a picture that isn\'t a full panorama',async()=>{
 // Left half red, right half blue: looking back (yaw 180), the view's left is the right half and its right the left half.
 const w=720,h=360,raw=Buffer.alloc(w*h*3);for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw.set(x<w/2?RED:BLUE,(y*w+x)*3);
 const pano=await sharp(raw,{raw:{width:w,height:h,channels:3}}).png().toBuffer();
 const back=await panoramaView(pano,{yaw:-180,pitch:0,hfov:90,width:1600,height:900});
 const W=back.width,H=back.height;
 near(await pixel(back,Math.round(W*0.45),H/2),BLUE,'left of the seam');near(await pixel(back,Math.round(W*0.55),H/2),RED,'right of the seam');
 // No other colour anywhere: the seam is sampled from both of its sides, never from a wrong column.
 const px=await sharp(back.bytes).raw().toBuffer();
 for(let i=0;i<px.length;i+=3)assert.ok(px[i+1]<=21,'only red and blue at '+i/3);
 // Straight up and straight down stay whole (the poles).
 for(const pitch of [90,-90])assert.equal((await panoramaView(pano,{yaw:0,pitch,hfov:90,width:1000,height:1000})).width,1024);
 // Not 2:1: not a full sphere, so not drawn (the Studio would show the wrong view).
 const flat=await sharp({create:{width:1600,height:900,channels:3,background:'#000'}}).png().toBuffer();
 await assert.rejects(panoramaView(flat,{yaw:0,pitch:0,hfov:90,width:1600,height:900}),/full 360° panorama/);
 // A far larger panorama than the view needs is reduced first, and still lands right.
 const big=await panorama(400,[{lon:0,lat:0,r:6,c:GREEN}]);
 const tiny=await panoramaView(big,{yaw:0,pitch:0,hfov:179,width:4000,height:1000});
 assert.deepEqual([tiny.width,tiny.height],[3840,960]);near(await pixel(tiny,1920,480),GREEN,'reduced, centre');
});

test('the interior through fetchFrame: a JPEG panorama is read for the interior only',async()=>{
 const jpeg=await sharp({create:{width:512,height:256,channels:3,background:'#808080'}}).jpeg().toBuffer();
 const answer=async()=>new Response(jpeg,{headers:{'content-type':'image/jpeg','x-frame-size':'512x256'}});
 const interior=parseFrameState({brand:'demo',model:'suv',view:'interior',scene:'front',yaw:0,pitch:0,hfov:90,viewWidth:16,viewHeight:9});
 let accept;const got=await fetchFrame({origin:'https://c.test',secret:'s',state:interior,log:()=>{},fetchImpl:async(u,i)=>{accept=new Headers(i.headers).get('accept');return answer()}});
 assert.equal(got.contentType,'image/jpeg');assert.match(accept,/image\/jpeg/);
 await assert.rejects(fetchFrame({origin:'https://c.test',secret:'s',state:parseFrameState({brand:'demo',model:'suv',view:'exterior',frameIndex:1}),log:()=>{},fetchImpl:answer}),/isn’t a picture/);
});
