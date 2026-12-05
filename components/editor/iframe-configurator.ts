'use client';
import {NOT_CONNECTED} from '@/lib/frame-words';
import type {Capture,ConfiguratorAdapter,ConfiguratorOptions} from './configurator';
import type {FrameReference,UsedFrame} from '@/lib/frame-store';

// Today's configurator behind the adapter: the person chooses the colour, trim
// and view inside the configurator's own page (an iframe, framed with
// `?studio=1`). That page tells the Studio which view it is on with a
// `studio:state` message (its `studio:ready` once it can answer, and an answer
// to every `studio:getState`), posted only to the Studio's origin. capture()
// asks for the view, then sends the last state it heard from THIS frame to
// /api/frames/current, which checks the company may use the car and keeps the
// configurator's exact frame (server to server; the secret never reaches the
// browser). No screenshot, no tab capture: a configurator that sends no state
// is "not connected yet", and capture() says so.
// The configurator cannot list its options yet, so getOptions() returns empty
// lists and the set* functions refuse (controlsInEditor is false).

const NONE:ConfiguratorOptions={colours:[],trims:[],views:[],frames:0};
const IN_CONFIGURATOR='Choose this in the configurator.';
/** How long "Use this view" waits for the configurator to answer studio:getState before using the last state it sent. */
export const STATE_WAIT_MS=1500;
export const FRAME_ROUTE='/api/frames/current';

type Heard={source:MessageEventSource;state:Record<string,unknown>};
// What makes the picture (the fields of a frame's reference, lib/frame-store.ts): the same values, the same view.
const PICTURE=['brand','model','trim','colour','color','lighting','view','frameIndex','frameCount','interaction','variant','scene','yaw','pitch','hfov','viewWidth','viewHeight'] as const;
/** The configurator's state as far as the picture goes, in one order. Anything else it sends (a counter, a time) doesn't change the view. */
export const stateKey=(state:Record<string,unknown>)=>JSON.stringify(PICTURE.map(k=>state[k]??null));

/** frame(): the configurator's iframe now (it can change when the car changes). url: the configurator's address, for its origin. */
export function iframeConfigurator(frame:()=>HTMLIFrameElement|null,url:()=>string,{fetchImpl=(...a:Parameters<typeof fetch>)=>fetch(...a),win=typeof window==='undefined'?null:window}:{fetchImpl?:typeof fetch;win?:Pick<Window,'addEventListener'|'removeEventListener'>|null}={}):ConfiguratorAdapter{
 let disposed=false,last:Heard|null=null;
 const waiting=new Set<()=>void>();
 const origin=()=>{try{return new URL(url()).origin}catch{return ''}};
 // Only the framed configurator itself, from its own origin, and only these two messages.
 const receive=(event:MessageEvent)=>{
  const source=frame()?.contentWindow;
  if(!source||event.source!==source||event.origin!==origin())return;
  const data=event.data as {type?:unknown;state?:unknown}|null;
  if(!data||typeof data!=='object'||(data.type!=='studio:state'&&data.type!=='studio:ready'))return;
  if(!data.state||typeof data.state!=='object'||Array.isArray(data.state))return;
  last={source,state:data.state as Record<string,unknown>};
  waiting.forEach(done=>done());
 };
 win?.addEventListener('message',receive as EventListener);
 async function currentState(){
  const target=frame()?.contentWindow,to=origin();
  if(!target||!to)return null;
  await new Promise<void>(resolve=>{
   const done=()=>{waiting.delete(done);clearTimeout(timer);resolve()};
   const timer=setTimeout(done,STATE_WAIT_MS);waiting.add(done);
   try{target.postMessage({type:'studio:getState'},to)}catch{done()/* the frame navigated away: the last state below decides */}
  });
  return last&&last.source===target?last.state:null;
 }
 const refuse=async()=>{throw new Error(IN_CONFIGURATOR)};
 return {
  controlsInEditor:false,
  getOptions:async()=>NONE,
  setColour:refuse,
  setTrim:refuse,
  setView:refuse,
  setFrame:refuse,
  async capture():Promise<Capture>{
   if(disposed)throw new Error('The configurator is closed.');
   if(!frame())throw new Error('Open a configurator first.');
   const state=await currentState();
   if(!state)throw new Error(NOT_CONNECTED);
   const r=await fetchImpl(FRAME_ROUTE,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state}),signal:AbortSignal.timeout(90_000)});
   const d=await r.json().catch(()=>({})) as {id?:string;url?:string;width?:number;height?:number;view?:string;finish?:string;reference?:FrameReference;error?:string};
   if(!r.ok||!d.id||!d.url)throw new Error(d.error||'The configurator’s frame couldn’t be kept. Try again.');
   return {id:d.id,url:d.url,width:d.width||0,height:d.height||0,view:d.view||'',finish:d.finish||'',state:{view:d.view,colour:d.finish},stateKey:stateKey(state),...d.reference?{frame:{id:d.id,reference:d.reference}}:{}};
  },
  // Generate's question before taking a view again: is the configurator still on the view already taken?
  // Nothing is sent to the Studio's server; a configurator that doesn't answer is not the same view.
  async sameState(key:string){
   if(disposed||!frame())return false;
   const state=await currentState();
   return !!state&&stateKey(state)===key;
  },
  dispose(){disposed=true;win?.removeEventListener('message',receive as EventListener);waiting.forEach(done=>done())},
 };
}

// A frame's file expires (a bucket rule on frames/); its reference stays with the work that used it.
// Before a tool sends work that uses frames (a regenerate, a variation, a reopened line-up), each is
// taken again through the same route (/api/frames/current with `restore`), counted against the
// company's limits like any view: a frame whose file is still there is answered at once, nothing asked
// of the configurator and nothing counted. A refusal is the route's own sentence (the day's views used,
// the car or its colour gone).
export async function restoreFrames(frames:(UsedFrame|null|undefined)[],fetchImpl:typeof fetch=(...a)=>fetch(...a)){
 const seen=new Set<string>();
 for(const f of frames){
  if(!f||seen.has(f.id))continue;seen.add(f.id);
  const r=await fetchImpl(FRAME_ROUTE,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:f.reference,restore:f.id}),signal:AbortSignal.timeout(90_000)});
  if(!r.ok){const d=await r.json().catch(()=>({})) as {error?:string};throw new Error(d.error||'The configurator’s view couldn’t be taken again. Try again.')}
 }
}
