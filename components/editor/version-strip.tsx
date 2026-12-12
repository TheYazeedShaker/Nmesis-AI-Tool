'use client';
import * as React from 'react';
import {AlertCircle,ImageIcon} from 'lucide-react';
import {QUALITY_LABEL,failedWords,type Version} from './parts';

// Key visual's versions (owner, 2026-12-12): one row of equal 16:9 pictures under the image, newest first,
// the one shown ringed. It scrolls sideways with snap, and a soft edge says when there are more. Shown only
// once there are two or more versions (one is the image itself). Each picture is a button named with its
// title, quality and time; one still being made shows a spinner, one that failed a warning sign. Styles:
// app/key-visual/editor-visuals.css (.kv-versions-*).

export function VersionStrip({versions,current,onPick}:{versions:Version[];current:string|null;onPick:(id:string)=>void}){
 const list=React.useRef<HTMLUListElement>(null),id=React.useId().replace(/[^a-zA-Z0-9]/g,'')+'-versions';
 const [edges,setEdges]=React.useState({start:false,end:false});
 const measure=React.useCallback(()=>{const el=list.current;if(!el)return;const start=el.scrollLeft>1,end=el.scrollLeft+el.clientWidth<el.scrollWidth-1;setEdges(e=>e.start===start&&e.end===end?e:{start,end})},[]);
 React.useEffect(()=>{const el=list.current;if(!el)return;measure();if(typeof ResizeObserver==='undefined')return;const watch=new ResizeObserver(measure);watch.observe(el);return()=>watch.disconnect()},[measure,versions.length]);
 // The one shown stays in view when it changes (a new version, a pick from elsewhere).
 // Sideways only (the list is the buttons' offset parent): the page itself never scrolls for it.
 React.useEffect(()=>{const el=list.current;if(!current||!el)return;const item=el.querySelector<HTMLElement>(`[data-version="${CSS.escape(current)}"]`);if(!item)return;
  const left=item.offsetLeft,right=left+item.offsetWidth;if(left<el.scrollLeft)el.scrollLeft=left;else if(right>el.scrollLeft+el.clientWidth)el.scrollLeft=right-el.clientWidth},[current,versions.length]);
 if(versions.length<2)return null;
 return <section className="kv-versions" aria-labelledby={id}>
  <h2 className="kv-versions-title" id={id}>Versions <span className="ds-muted">{versions.length}</span></h2>
  <div className="kv-versions-frame" data-more-start={edges.start||undefined} data-more-end={edges.end||undefined}>
   <ul className="kv-versions-list" ref={list} onScroll={measure}>
    {versions.map(v=>{const name=`${v.label||`Version ${v.n}`} · ${QUALITY_LABEL[v.quality]} · ${v.at}`;const state=v.status==='working'?'In progress':v.status==='failed'?failedWords(v.used):'';
     return <li key={v.id}>
      <button type="button" className="kv-version" data-version={v.id} data-status={v.status} aria-current={v.id===current||undefined} title={state?`${name} · ${state}`:name} onClick={()=>onPick(v.id)}>
       {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
       {v.src?<img src={v.src} alt="" loading="lazy" decoding="async"/>:v.status==='working'?<span className="ds-spinner" aria-hidden="true"/>:v.status==='failed'?<AlertCircle aria-hidden="true"/>:<ImageIcon aria-hidden="true"/>}
       <span className="ds-sr-only">{name}{state?` · ${state}`:''}</span>
      </button>
     </li>})}
   </ul>
  </div>
 </section>;
}
