'use client';
import {LiveFrame} from './live-frame';
import * as React from 'react';
import {Images,X} from 'lucide-react';
import {Button,IconButton} from '@/components/ds/button';
import {Dialog} from '@/components/ds/dialog';
import {Banner} from '@/components/ds/shell';
import {Field,Input} from '@/components/ds/field';
import type {Configurator} from '@/lib/configurators';
import type {CarView} from '@/lib/storyboards';
import {ConfiguratorStage} from './parts';
import {iframeConfigurator} from './iframe-configurator';
import type {ConfiguratorAdapter,ConfiguratorOptions} from './configurator';

// Story, the car (Phase 3 group 2): the configurator in the canvas behind the
// adapter (components/editor/configurator.ts), and the story's car views under
// it. "Use this view" keeps the configurator's exact frame, never
// cropped; when the configurator isn't connected to the Studio it says so, and
// nothing else is offered. A saved key visual can still be used as a view. The
// story's one next step is Generate in the settings panel ("Plan the shots"),
// so the canvas has no button of its own for it.

export const MAX_VIEWS=10;
export type SavedVisual={id:string;title?:string};
const NO_OPTIONS:ConfiguratorOptions={colours:[],trims:[],views:[],frames:0};

export function StoryCar({config,views,onViews,onLabel,locked,disabled,library}:{
 config:Configurator;views:CarView[];
 /** Saves the story with these views (label: what the screen says meanwhile). */onViews:(views:CarView[],label:string)=>void;
 /** A view's label while typing (saved with the story). */onLabel:(id:string,label:string)=>void;
 /** The story has shots: its car is set. */locked:boolean;disabled:boolean;library:SavedVisual[];
}){
 const frame=React.useRef<HTMLIFrameElement>(null);
 const [adapter,setAdapter]=React.useState<ConfiguratorAdapter|null>(null),[options,setOptions]=React.useState<ConfiguratorOptions>(NO_OPTIONS),[turn,setTurn]=React.useState(0);
 const [busy,setBusy]=React.useState(''),[error,setError]=React.useState(''),[notice,setNotice]=React.useState('');
 const [picker,setPicker]=React.useState(false);
 const full=views.length>=MAX_VIEWS,off=disabled||locked||!!busy;
 // One adapter per configurator page; the remote-control adapter will slot in here.
 React.useEffect(()=>{
  const address=config.url,a=iframeConfigurator(()=>frame.current,()=>address);
  setAdapter(a);setOptions(NO_OPTIONS);setTurn(0);
  let live=true;
  a.getOptions().then(o=>{if(live)setOptions(o)},(e:unknown)=>{if(live)setError(e instanceof Error?e.message:'The configurator did not say what it offers.')});
  return ()=>{live=false;a.dispose()};
 },[config.url]);

 async function capture(){
  if(full){setError(`Use up to ${MAX_VIEWS} car views.`);return}
  if(!adapter)return;
  setBusy('capture');setError('');setNotice('');
  try{
   const shot=await adapter.capture();
   onViews([...views,{id:shot.id,label:shot.view||'Configurator view'}],'Saving car views…');
   setNotice('View added: the exact frame from the configurator. Give it a descriptive label below.');
  }catch(e){setError((e as Error).message)}
  finally{setBusy('')}
 }

 return <div className="ds-stack editor-storyboard-car">
  {error&&<div className="ds-row"><Banner kind="bad">{error}</Banner><IconButton label="Dismiss" size="sm" onClick={()=>setError('')}><X aria-hidden="true"/></IconButton></div>}
  {notice&&<p className="ds-help" role="status">{notice}</p>}
  {locked
   ?<p className="ds-note">This story’s car is set: its shots were planned from these views. Start a new story for another car.</p>
   :<ConfiguratorStage frame={turn} frames={options.frames} onFrame={f=>{setTurn(f);adapter?.setFrame(f).catch((e:unknown)=>setError(e instanceof Error?e.message:'The configurator did not turn.'))}} onCapture={()=>void capture()} capturing={busy==='capture'}>
     <LiveFrame frameRef={frame} url={config.url} name={config.name}/>
    </ConfiguratorStage>}
  <section className="ds-stack" aria-labelledby="story-views-title">
   <div className="ds-row">
    <h2 className="editor-section-title" id="story-views-title">Car views · {views.length} / {MAX_VIEWS}</h2>
    <span className="ds-spacer"/>
    {!locked&&<Button size="sm" kind="quiet" icon={<Images aria-hidden="true"/>} disabled={off||full} onClick={()=>setPicker(true)}>Use a saved key visual</Button>}
   </div>
   {views.length
    ?<ol className="editor-storyboard-views" aria-label="Car views">{views.map((v,i)=><li key={v.id} className="editor-storyboard-view">
      <div className="editor-storyboard-frame">
       {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
       <img crossOrigin="anonymous" src={'/api/assets/'+v.id} alt={'Car view '+(i+1)}/>
      </div>
      <div className="ds-row">
       <Field label={`View ${i+1}`} className="editor-storyboard-grow"><Input value={v.label} onChange={e=>onLabel(v.id,e.target.value)} placeholder="Front three-quarter · black paint" maxLength={100} disabled={disabled}/></Field>
       {!locked&&<IconButton label={'Remove car view '+(i+1)} size="sm" disabled={off} onClick={()=>onViews(views.filter(x=>x.id!==v.id),'Saving car views…')}><X aria-hidden="true"/></IconButton>}
      </div>
     </li>)}</ol>
    :<p className="ds-muted">Use a clean front three-quarter view first. Add side and rear angles to support more storyboard angles. Keep the same colour, wheels and trim in every view.</p>}
   <p className="ds-help">{locked?'Only the car views are chosen here.':'Only the car views are chosen here. When your views are in, describe your idea in the settings and choose Plan the shots; nothing is generated until you approve it.'}</p>
  </section>
  <Dialog open={picker} onClose={()=>setPicker(false)} title="Use a saved key visual" wide>
   {library.length
    ?<ul className="ds-grid dense editor-storyboard-library" aria-label="Saved key visuals">{library.slice(0,36).map(v=><li key={v.id}>
      <button type="button" className="editor-storyboard-pick" disabled={views.some(x=>x.id===v.id)||full} onClick={()=>{setPicker(false);onViews([...views,{id:v.id,label:v.title||'Saved car visual'}],'Adding saved visual…')}}>
       {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
       <img crossOrigin="anonymous" src={'/api/assets/'+v.id} alt=""/>
       <span className="ds-truncate">{v.title||'Saved car visual'}</span>
      </button>
     </li>)}</ul>
    :<p className="ds-muted">No saved key visuals yet. Use a view from the configurator.</p>}
  </Dialog>
 </div>;
}
