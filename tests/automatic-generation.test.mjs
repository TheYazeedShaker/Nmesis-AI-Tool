import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import ts from 'typescript';

// Exercise the actual page handlers (Generate and its frame) with the configurator and provider boundaries controlled.
// Generate in live mode takes the configurator's exact frame through the adapter (app/api/frames/current): no tab
// sharing, no screenshot, no review step; when the configurator isn't connected it says so and nothing is paid.
const source=fs.readFileSync(new URL('../app/key-visual/page.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const handlers={};
function visit(node){if(ts.isFunctionDeclaration(node)&&['autoGenerate','takeFrame'].includes(node.name?.text))handlers[node.name.text]=node.getText(ast);ts.forEachChild(node,visit)}visit(ast);
assert(handlers.autoGenerate&&handlers.takeFrame);
const js=ts.transpileModule(handlers.takeFrame+'\n'+handlers.autoGenerate,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const NOT_CONNECTED='This configurator isn’t connected to the Studio yet.';
const FRAME={id:'frame-id',url:'/api/assets/frame-id',width:1920,height:1080,view:'Exterior · frame 12 of 81',finish:'Base · Demo Grey · Outdoor',state:{}};
function harness(overrides={}){
 const calls=[];
 const scope={preparingRef:{current:false},working:{current:false},moodUpload:'',moodUploadError:'',linking:false,status:{generation:true},link:'',reference:{key:'upload:mood',provider:'upload',assetId:'mood',name:'Mood'},tier:'2k',view:{src:'old-view'},mode:'live',
  adapter:{current:{capture:async()=>{calls.push('frame');return FRAME}}},captureVersion:{current:1},configurator:{id:'car',url:'https://car.test'},savedViews:{current:{}},pinOf:{current:new Map()},NOT_CONNECTED,
  generate:async(_,refs)=>{calls.push({generate:refs});return [{id:'made',status:'ready'}]},resolveReference:async item=>({src:'/api/assets/'+item.assetId,name:item.name}),
  addLink:async url=>{calls.push({link:url});scope.pinOf.current.set('link:pin','https://pinterest.com/pin/123');return {key:'link:pin',provider:'pinterest',assetId:'pin',name:'Pin'}},
  enlarge:async v=>{calls.push({enlarge:v.id});return v},studioFetch:async()=>{calls.push('topaz-check');return {}},responseJson:async()=>({available:true}),
  setPreparing:v=>calls.push(['preparing',v]),setError:v=>{if(v)calls.push({error:v})},setView:v=>calls.push({view:v}),AbortSignal,setConnectionOpen:()=>calls.push('connect'),setProgress:v=>calls.push({progress:typeof v==='function'?'next':v&&v.phase}),
  ...overrides};
 const context=vm.createContext(scope);vm.runInContext(js,context);return {scope,calls,run:()=>context.autoGenerate()};
}
test('Generate takes the configurator’s exact frame, then generates once with it, without review',async()=>{
 const h=harness();await h.run();
 const paid=h.calls.filter(v=>v?.generate);assert.equal(paid.length,1);
 assert.equal(paid[0].generate.view.src,'/api/assets/frame-id','the stored frame, not a screenshot');
 assert.equal(paid[0].generate.view.title,FRAME.view);assert.equal(paid[0].generate.view.finish,FRAME.finish);
 assert.equal(h.scope.savedViews.current.car.map(v=>v.id).join(),'frame-id','kept as a saved angle');
 assert.deepEqual(h.calls.filter(v=>Array.isArray(v)&&v[0]==='preparing').map(v=>v[1]),[true,false]);
 // The progress starts at its first real step, taking the view, and moves on from there; no 8K step at 2K.
 assert.equal(h.calls.find(v=>v?.progress)?.progress,'view');assert(!h.calls.some(v=>v?.enlarge||v==='topaz-check'));
});
test('a configurator that isn’t connected says so, and nothing is paid or offered instead',async()=>{
 const h=harness({adapter:{current:{capture:async()=>{throw new Error(NOT_CONNECTED)}}}});await h.run();
 assert(!h.calls.some(v=>v?.generate));assert.deepEqual(h.calls.find(v=>v?.error),{error:NOT_CONNECTED});
 assert.equal(h.scope.preparingRef.current,false,'the lock is released');
 const none=harness({adapter:{current:null}});await none.run();assert.deepEqual(none.calls.find(v=>v?.error),{error:NOT_CONNECTED});
});
test('changing the car while the frame is fetched prevents a stale paid generation',async()=>{
 const h=harness();h.scope.adapter.current.capture=async()=>{h.scope.captureVersion.current++;return FRAME};await h.run();
 assert(!h.calls.some(v=>v?.generate));assert.match(h.calls.find(v=>v?.error).error,/vehicle changed/);
});
test('double click cannot start two frame or paid requests',async()=>{
 let release;const h=harness();h.scope.adapter.current.capture=()=>new Promise(r=>release=r);
 const first=h.run();await Promise.resolve();await h.run();while(!release)await Promise.resolve();release(FRAME);await first;
 assert.equal(h.calls.filter(v=>v?.generate).length,1);
});
test('a saved angle and a link typed but not added generate without asking the configurator again',async()=>{
 const h=harness({mode:'capture',view:{src:'/api/assets/saved'},reference:null,link:'https://pinterest.com/pin/123'});await h.run();
 assert(!h.calls.includes('frame'));assert.equal(h.calls.find(v=>v?.generate).generate.view.src,'/api/assets/saved');
 assert.deepEqual(h.calls.find(v=>v?.link),{link:'https://pinterest.com/pin/123'},'the typed link is added first');
 const paid=h.calls.find(v=>v?.generate).generate;assert.equal(paid.mood.src,'/api/assets/pin');assert.equal(paid.pin,'https://pinterest.com/pin/123');
});
test('no reference: Generate says so and nothing is taken or paid',async()=>{
 const h=harness({reference:null});await h.run();
 assert(!h.calls.includes('frame'));assert(!h.calls.some(v=>v?.generate));assert.match(h.calls.find(v=>v?.error).error,/Add a reference first/);
});
test('8K: the enlargement is checked before anything is spent, then runs on the 4K image',async()=>{
 const h=harness({tier:'8k'});await h.run();
 const order=h.calls.filter(v=>v==='topaz-check'||v==='frame'||v?.generate||v?.enlarge).map(v=>typeof v==='string'?v:Object.keys(v)[0]);
 assert.deepEqual(order,['topaz-check','frame','generate','enlarge']);
 const off=harness({tier:'8k',responseJson:async()=>({available:false})});await off.run();
 assert(!off.calls.some(v=>v?.generate),'nothing is paid when 8K can’t run');assert.match(off.calls.find(v=>v?.error).error,/8K isn’t available/);
});
// Distinct views, not requests (owner, 2026-12-06): Generate reuses the view already taken while the configurator still
// shows it, and takes it again only when the state changed.
const TAKEN={id:'frame-taken',src:'/api/assets/frame-taken',title:'Exterior · frame 12 of 81',finish:'Base · Demo Grey · Outdoor',frame:{id:'frame-taken',reference:{brand:'demo',model:'suv',view:'exterior',frameIndex:12}},stateKey:'["demo","suv",12]'};
test('Generate reuses the view already taken while the configurator’s state is unchanged: no new frame, nothing counted',async()=>{
 const asked=[];const h=harness({view:TAKEN});h.scope.adapter.current.sameState=async key=>{asked.push(key);return true};await h.run();
 assert.deepEqual(asked,[TAKEN.stateKey],'the configurator is asked whether it still shows that view');
 assert(!h.calls.includes('frame'),'no new frame is taken');
 assert.equal(h.calls.find(v=>v?.generate).generate.view,TAKEN,'the view already taken is the one generated with');
 assert(!h.calls.some(v=>v?.view),'the chosen view stays as it is');
});
test('Generate takes the view again when the state changed, when the configurator can’t say, or for a view with no state',async()=>{
 const changed=harness({view:TAKEN});changed.scope.adapter.current.sameState=async()=>false;await changed.run();
 assert(changed.calls.includes('frame'));assert.equal(changed.calls.find(v=>v?.generate).generate.view.src,'/api/assets/frame-id');
 const older=harness({view:TAKEN});await older.run();// an adapter that can't compare (no sameState)
 assert(older.calls.includes('frame'));
 const noKey=harness({view:{...TAKEN,stateKey:undefined}});noKey.scope.adapter.current.sameState=async()=>true;await noKey.run();
 assert(noKey.calls.includes('frame'),'a view taken before the state was kept with it');
 // The frame just taken keeps its state for the next Generate.
 const fresh=harness();fresh.scope.adapter.current.capture=async()=>({...FRAME,stateKey:'["demo","suv",13]'});await fresh.run();
 assert.equal(fresh.calls.find(v=>v?.generate).generate.view.stateKey,'["demo","suv",13]');
});
test('the Key visual never shares a tab',()=>{
 assert.doesNotMatch(source,/getDisplayMedia|setCaptureHandleConfig|live-capture|Share this tab|Upload a screenshot/);
});
