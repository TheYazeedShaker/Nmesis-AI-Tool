// The editor's side of the soft lock without a heartbeat (fix/presence-cost,
// lib/editor/presence-session.ts): it talks to the Studio on opening, on "Edit
// anyway" and on leaving, never on a timer. Driven on a fake page with a fake
// clock; the server side (expiry, Save renewing, access) is in
// tests/editor-v2-server.test.mjs. Synthetic data only.
import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PresenceSession} from '../lib/editor/presence-session.ts';

const src=(p)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const flushed=async()=>{for(let i=0;i<6;i++)await Promise.resolve()};
const MIN=60_000;

/** An editor opened on a fake page. `others` is what the Studio answers; every call is in `calls`. */
function editor({others=[]}={}){
 const calls=[],listeners=new Map(),states=[];
 const page={
  addEventListener:(type,fn)=>listeners.set(type,fn),
  removeEventListener:(type,fn)=>{if(listeners.get(type)===fn)listeners.delete(type)},
  fire:(type,e={})=>listeners.get(type)?.(e),
 };
 const s=new PresenceSession({
  say:async(editing)=>{calls.push('POST '+editing);return others},
  leave:()=>calls.push('DELETE'),
  page,onChange:(st)=>states.push(st),
 });
 return {s,calls,page,listeners,states,last:()=>states.at(-1)};
}

test('an idle open editor makes no presence call in 10 minutes, and starts no timer',async(t)=>{
 mock.timers.enable({apis:['setInterval','setTimeout','Date']});t.after(()=>mock.timers.reset());
 const interval=t.mock.method(globalThis,'setInterval'),timeout=t.mock.method(globalThis,'setTimeout');
 const e=editor();await flushed();
 assert.deepEqual(e.calls,['POST false','POST true'],'opening: here, then editing (nobody else is)');
 assert.deepEqual(e.last(),{checked:true,others:[],editing:true,forced:false});
 const opened=e.calls.length;
 for(let m=0;m<10;m++){mock.timers.tick(MIN);await flushed()}
 assert.equal(e.calls.length-opened,0,'10 idle minutes: zero presence calls');
 assert.equal(interval.mock.callCount(),0,'no interval timer');assert.equal(timeout.mock.callCount(),0,'no timer at all');
 e.s.close();
 assert.deepEqual(e.calls.slice(opened),['DELETE'],'closing: one DELETE');
});

test('the hook has no interval: the 20 s heartbeat is gone',()=>{
 for(const f of ['components/canvas/use-presence.ts','lib/editor/presence-session.ts']){
  assert.doesNotMatch(src(f),/setInterval|setTimeout|BEAT_MS/,f);
 }
 assert.doesNotMatch(src('lib/editor/presence.ts'),/PRESENCE_BEAT_MS|PRESENCE_GONE_MS/);
 assert.match(src('lib/editor/presence.ts'),/PRESENCE_TTL_MS=30\*60_000/);
});

test('leaving: the page going sends one DELETE; the editor closing after it sends no second one',async()=>{
 const e=editor();await flushed();
 e.page.fire('pagehide',{persisted:false});
 e.s.close();
 assert.deepEqual(e.calls,['POST false','POST true','DELETE']);
 assert.equal(e.listeners.size,0,'no listener left behind');
});

test('leaving: the editor closing (another page in the Studio) sends one DELETE',async()=>{
 const e=editor();await flushed();
 e.s.close();e.page.fire('pagehide');
 assert.deepEqual(e.calls,['POST false','POST true','DELETE']);
});

test('someone else editing: opens read only with one call; "Edit anyway" is one more, as before',async()=>{
 const e=editor({others:[{name:'Demo Person',editing:true}]});await flushed();
 assert.deepEqual(e.calls,['POST false']);
 assert.deepEqual(e.last(),{checked:true,others:[{name:'Demo Person',editing:true}],editing:false,forced:false});
 e.s.editAnyway();await flushed();
 assert.deepEqual(e.calls,['POST false','POST true']);
 assert.equal(e.last().editing,true);assert.equal(e.last().forced,true);
});

test('back from the back/forward cache after leaving: here again with one POST, as it was',async()=>{
 const e=editor();await flushed();
 e.page.fire('pagehide',{persisted:true});
 e.page.fire('pageshow',{persisted:true});await flushed();
 assert.deepEqual(e.calls,['POST false','POST true','DELETE','POST true']);
 e.page.fire('pageshow',{persisted:false});await flushed();
 assert.equal(e.calls.length,4,'an ordinary page show is not an opening');
});

test('a failed presence call leaves the editor usable and is not retried',async()=>{
 const calls=[];let states=[];
 const page={addEventListener(){},removeEventListener(){}};
 new PresenceSession({say:async(ed)=>{calls.push(ed);return null},leave:()=>{},page,onChange:(s)=>states.push(s)});
 await flushed();
 assert.deepEqual(calls,[false,true]);assert.equal(states.at(-1).editing,true);assert.equal(states.at(-1).checked,true);
});
