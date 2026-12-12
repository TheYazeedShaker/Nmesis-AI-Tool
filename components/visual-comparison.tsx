'use client';
import {useState} from 'react';
import type {Visual} from '@/lib/studio';
import {Field,Select} from '@/components/ds/field';

// Compare a result with what it was made from (owner, 2026-12-12): the reference, the car's view, or the
// picture before an upscale or area edit. Opens side by side; a wipe slider is the other way to look. On the
// design system's controls and tokens (app/key-visual/editor-visuals.css .kv-compare-*), readable in light
// and dark. The range is a native slider: arrow keys move it.
export type CompareWith='inspiration'|'car'|'original';
export function compareOptions(visual:Visual):{id:CompareWith;label:string;src:string}[]{return [
 ...(visual.moodId?[{id:'inspiration' as const,label:'Your reference',src:'/api/assets/'+visual.moodId}]:[]),
 ...(visual.sourceId?[{id:'car' as const,label:'Your car view',src:'/api/assets/'+visual.sourceId}]:[]),
 ...((visual.upscale||visual.areaEdit)?[{id:'original' as const,label:'Before this edit',src:(visual.upscale||visual.areaEdit)!.parentSrc}]:[]),
]}
export function VisualComparison({visual,start}:{visual:Visual;start?:CompareWith}){
 const options=compareOptions(visual);
 const [reference,setReference]=useState<CompareWith>(start&&options.some(o=>o.id===start)?start:options[0]?.id||'inspiration');
 const [mode,setMode]=useState<'side'|'wipe'>('side');
 const [position,setPosition]=useState(50);
 const chosen=options.find(o=>o.id===reference)||options[0];
 if(!chosen)return <section className="kv-comparison" aria-label="Compare">
  {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
  <img crossOrigin="anonymous" className="kv-compare-single" src={visual.src} alt={visual.title}/>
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
  {mode==='side'
   ?<div className="kv-compare-pair">
    {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
    <figure><figcaption>Result</figcaption><img crossOrigin="anonymous" src={visual.src} alt={visual.title}/></figure>
    {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
    <figure><figcaption>{chosen.label}</figcaption><img crossOrigin="anonymous" key={chosen.src} src={chosen.src} alt={chosen.label}/></figure>
   </div>
   :<>
    <div className="kv-compare-wipe" style={{aspectRatio:visual.width&&visual.height?`${visual.width}/${visual.height}`:'16/9'}}>
     {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
     <img crossOrigin="anonymous" src={visual.src} alt={visual.title}/>
     {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
     <img crossOrigin="anonymous" key={chosen.src} style={{clipPath:`inset(0 ${100-position}% 0 0)`}} src={chosen.src} alt={chosen.label}/>
     <span className="kv-compare-tag" data-side="start">{chosen.label}</span><span className="kv-compare-tag" data-side="end">Result</span>
     <span className="kv-compare-divider" style={{left:position+'%'}} aria-hidden="true"/>
    </div>
    <Field label={`How much of ${chosen.label.toLowerCase()} shows: ${position}%`} help="Both pictures keep their proportions. A different angle or crop won’t line up exactly.">
     <input className="kv-compare-range" type="range" min={0} max={100} value={position} onChange={e=>setPosition(Number(e.target.value))}/>
    </Field>
   </>}
 </section>;
}
