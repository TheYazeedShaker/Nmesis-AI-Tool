'use client';
import * as React from 'react';
import {Check} from 'lucide-react';

// Key visual's generation progress (owner, 2026-12-12): in place of the picture while it is made, or over it
// while it is enlarged or loads. The real steps the page goes through (taking the configurator's view and
// preparing the reference, the generation request, the optional 8K enlargement, the picture loading), the
// step in words (role="status", read out when it changes), and the time so far. No percentage: the
// generation reports none. The source frame shows dimmed under a slow shimmer, still when the system asks
// for less movement. Styles: app/key-visual/editor-visuals.css (.kv-progress-*).

export type ProgressPhase='view'|'generate'|'upscale'|'finish';
const WORDS:Record<ProgressPhase,{title:string;note:string}>={
 view:{title:'Taking your view',note:'The configurator’s exact frame, with your reference.'},
 generate:{title:'Generating',note:'Light, materials and atmosphere. This can take a minute or two; keep this page open.'},
 upscale:{title:'Enlarging to 8K',note:'Your 4K image is saved. The 8K version can take a few minutes more.'},
 finish:{title:'Finishing',note:'Saving and loading your image.'},
};
const STEP:Record<ProgressPhase,string>={view:'Taking your view',generate:'Generating',upscale:'Enlarging to 8K',finish:'Finishing'};

/** Minutes and seconds since `from`, ticking once a second while shown. */
export function elapsedWords(ms:number){const s=Math.max(0,Math.floor(ms/1000));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`}
function useElapsed(from:number){
 const [now,setNow]=React.useState(()=>Date.now());
 React.useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t)},[]);
 return elapsedWords(now-from);
}

export function GenerationProgress({phase,startedAt,src,eightK,overlay,fromView=true}:{phase:ProgressPhase;startedAt:number;
 /** The picture it starts from (the car's frame), shown dimmed. */src?:string;
 /** The 8K enlargement is one of the steps. */eightK?:boolean;
 /** Over a picture already on screen (the configurator, a result), rather than in its place. */overlay?:boolean;
 /** It starts by taking the car's view (not a refinement). */fromView?:boolean}){
 const time=useElapsed(startedAt);
 const steps:ProgressPhase[]=[...(fromView?['view' as const]:[]),'generate',...(eightK?['upscale' as const]:[]),'finish'];
 const at=steps.indexOf(phase);
 return <div className="kv-progress" data-overlay={overlay||undefined}>
  {src&&<>{/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
   <img className="kv-progress-image" src={src} alt="" aria-hidden="true"/></>}
  <span className="kv-progress-shimmer" aria-hidden="true"/>
  <div className="kv-progress-card">
   <span className="kv-progress-head"><span className="ds-spinner" aria-hidden="true"/><b role="status">{WORDS[phase].title}</b><span className="kv-progress-time" title="Time so far"><span className="ds-sr-only">Time so far: </span>{time}</span></span>
   <span className="kv-progress-note">{WORDS[phase].note}</span>
   <ol className="kv-progress-steps" aria-label="Steps">
    {steps.map((s,i)=><li key={s} data-state={i<at?'done':i===at?'current':'next'} aria-current={i===at?'step':undefined}>
     <span className="kv-progress-dot" aria-hidden="true">{i<at&&<Check/>}</span>{STEP[s]}{i<at&&<span className="ds-sr-only"> (done)</span>}
    </li>)}
   </ol>
  </div>
 </div>;
}
