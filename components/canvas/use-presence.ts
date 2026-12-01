'use client';
import * as React from 'react';
import {studioFetch} from '@/lib/studio-fetch';
import {PresenceSession,type Presence,type PresenceState} from '@/lib/editor/presence-session';

// The soft lock (owner, 2026-11-21: one person edits; others see a note). On
// opening, the editor says it is here (POST /api/edits/<picture>/presence) and
// learns who else has the design open. If someone else is editing it, it opens
// read only with "Being edited by <name>" and "Edit anyway". It leaves (DELETE)
// when the page goes or the editor closes. There is no heartbeat: the Studio
// forgets a row 30 min after its last write, and a Save renews it
// (lib/editor/presence-session.ts). Nothing is locked on the server: "Edit
// anyway" always works. Before migration 0012 the Studio answers ready: false
// and the editor simply opens for editing.
export type {Presence};
const ASK_MS=8_000;

async function say(pictureId:string,editing:boolean):Promise<Presence[]|null>{
 try{
  const r=await studioFetch(`/api/edits/${pictureId}/presence`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({editing}),signal:AbortSignal.timeout(ASK_MS)});
  if(!r.ok){console.warn('[editor] presence not updated',{status:r.status});return null}
  const d=await r.json().catch(()=>({})) as {others?:Presence[]};
  return Array.isArray(d.others)?d.others.filter(o=>o&&typeof o.name==='string'):[];
 }catch(e){console.warn('[editor] presence not updated',{reason:e instanceof Error?e.name:'unknown'});return null}
}
function leave(pictureId:string){
 void studioFetch(`/api/edits/${pictureId}/presence`,{method:'DELETE',keepalive:true}).catch(e=>console.warn('[editor] presence not cleared',{reason:e instanceof Error?e.name:'unknown'}));
}

/** Who else is here, and whether this person is editing. `checked` is false until the first answer (or its failure). */
export function usePresence(pictureId:string,enabled:boolean){
 const [state,setState]=React.useState<PresenceState>({checked:!enabled,others:[],editing:false,forced:false});
 const session=React.useRef<PresenceSession|null>(null);
 React.useEffect(()=>{
  if(!enabled)return;
  const s=new PresenceSession({say:editing=>say(pictureId,editing),leave:()=>leave(pictureId),page:window,onChange:setState});
  session.current=s;
  return()=>{s.close();if(session.current===s)session.current=null};
 },[pictureId,enabled]);
 return {
  ...state,
  /** "Edit anyway": this person edits too (the others keep their own copy until they save). */
  editAnyway:()=>{session.current?.editAnyway()},
 };
}

/** "Being edited by Sam", "… by Sam and Alex", "… by Sam and 2 others". */
export function editedBy(others:Presence[]){
 const names=[...new Set(others.filter(o=>o.editing).map(o=>o.name.trim()||'A teammate'))];
 if(!names.length)return '';
 return 'Being edited by '+(names.length===1?names[0]:names.length===2?`${names[0]} and ${names[1]}`:`${names[0]} and ${names.length-1} others`);
}
