'use client';
import {NOT_CONNECTED} from '@/lib/frame-words';
import type {Capture,ConfiguratorAdapter,ConfiguratorOptions} from './configurator';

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
   const d=await r.json().catch(()=>({})) as {id?:string;url?:string;width?:number;height?:number;view?:string;finish?:string;error?:string};
   if(!r.ok||!d.id||!d.url)throw new Error(d.error||'The configurator’s frame couldn’t be kept. Try again.');
   return {id:d.id,url:d.url,width:d.width||0,height:d.height||0,view:d.view||'',finish:d.finish||'',state:{view:d.view,colour:d.finish}};
  },
  dispose(){disposed=true;win?.removeEventListener('message',receive as EventListener);waiting.forEach(done=>done())},
 };
}
