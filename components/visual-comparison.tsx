'use client';
import {useRef,useState,type KeyboardEvent,type PointerEvent} from 'react';
import {GripVertical} from 'lucide-react';
import type {Visual} from '@/lib/studio';
import {Field,Select} from '@/components/ds/field';

// Compare a result with what it was made from (owner, 2026-12-12): the reference, the car's view, or the
// picture before an upscale or area edit. Opens side by side; the slider is the other way to look.
// The window keeps one size whatever is chosen inside it (owner, 2026-12-12): the stage fills what the
// dialog leaves under the bar, in both ways of looking. In the slider both pictures fill the same frame,
// the result's shape, so they start at the same edge and line up; the handle on the pictures is the only
// control, dragged with a finger or the mouse, or moved with the arrow keys once focused.
// Styles: app/key-visual/editor-visuals.css .kv-compare-*.
export type CompareWith='inspiration'|'car'|'original';
export function compareOptions(visual:Visual):{id:CompareWith;label:string;src:string}[]{return [
 ...(visual.moodId?[{id:'inspiration' as const,label:'Your reference',src:'/api/assets/'+visual.moodId}]:[]),
 ...(visual.sourceId?[{id:'car' as const,label:'Your car view',src:'/api/assets/'+visual.sourceId}]:[]),
 ...((visual.upscale||visual.areaEdit)?[{id:'original' as const,label:'Before this edit',src:(visual.upscale||visual.areaEdit)!.parentSrc}]:[]),
]}
const clamp=(n:number)=>Math.min(100,Math.max(0,Math.round(n)));
export function VisualComparison({visual,start}:{visual:Visual;start?:CompareWith}){
 const options=compareOptions(visual);
 const [reference,setReference]=useState<CompareWith>(start&&options.some(o=>o.id===start)?start:options[0]?.id||'inspiration');
 const [mode,setMode]=useState<'side'|'wipe'>('side');
 const [position,setPosition]=useState(50);
 const frame=useRef<HTMLDivElement>(null);
 const ratio=visual.width&&visual.height?`${visual.width} / ${visual.height}`:'16 / 9';
 const chosen=options.find(o=>o.id===reference)||options[0];
 function follow(e:PointerEvent<HTMLDivElement>){const box=frame.current?.getBoundingClientRect();if(box&&box.width)setPosition(clamp((e.clientX-box.left)/box.width*100))}
 function grab(e:PointerEvent<HTMLDivElement>){if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);follow(e)}
 function drag(e:PointerEvent<HTMLDivElement>){if(e.currentTarget.hasPointerCapture(e.pointerId))follow(e)}
 function key(e:KeyboardEvent<HTMLSpanElement>){
  const step=e.shiftKey?10:2;
  const next=e.key==='ArrowLeft'||e.key==='ArrowDown'?position-step:e.key==='ArrowRight'||e.key==='ArrowUp'?position+step:e.key==='Home'?0:e.key==='End'?100:e.key==='PageDown'?position-10:e.key==='PageUp'?position+10:null;
  if(next===null)return;e.preventDefault();setPosition(clamp(next));
 }
 if(!chosen)return <section className="kv-comparison" aria-label="Compare">
  <div className="kv-compare-stage">
   {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
   <img crossOrigin="anonymous" className="kv-compare-single" src={visual.src} alt={visual.title}/>
  </div>
  <p className="ds-help">This image has nothing saved to compare it with.</p>
 </section>;
 return <section className="kv-comparison" aria-label="Compare">
  <div className="kv-compare-bar">
   {options.length>1&&<Field label="Compare with"><Select value={chosen.id} onChange={e=>setReference(e.target.value as CompareWith)}>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>}
   <div className="ds-segmented" role="group" aria-label="How to compare">
    <button type="button" aria-pressed={mode==='side'} onClick={()=>setMode('side')}>Side by side</button>
    <button type="button" aria-pressed={mode==='wipe'} onClick={()=>setMode('wipe')}>Slider</button>
   </div>
  </div>
  <div className="kv-compare-stage" data-mode={mode}>
   {mode==='side'
    ?<div className="kv-compare-pair">
     <figure><figcaption>{chosen.label}</figcaption>
      {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
      <img crossOrigin="anonymous" key={chosen.src} src={chosen.src} alt={chosen.label}/></figure>
     <figure><figcaption>Result</figcaption>
      {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
      <img crossOrigin="anonymous" src={visual.src} alt={visual.title}/></figure>
    </div>
    :<div ref={frame} className="kv-compare-wipe" style={{aspectRatio:ratio,['--kv-compare-ar' as string]:ratio.replace(/ /g,'')}} onPointerDown={grab} onPointerMove={drag}>
     {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
     <img crossOrigin="anonymous" src={visual.src} alt={visual.title} draggable={false}/>
     {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
     <img crossOrigin="anonymous" key={chosen.src} style={{clipPath:`inset(0 ${100-position}% 0 0)`}} src={chosen.src} alt={chosen.label} draggable={false}/>
     <span className="kv-compare-tag" data-side="start">{chosen.label}</span><span className="kv-compare-tag" data-side="end">Result</span>
     <span className="kv-compare-divider" style={{left:position+'%'}}>
      <span className="kv-compare-handle" role="slider" tabIndex={0} aria-label={`How much of ${chosen.label.toLowerCase()} shows`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={position} aria-valuetext={position+'%'} onKeyDown={key}><GripVertical aria-hidden="true"/></span>
     </span>
    </div>}
  </div>
 </section>;
}
