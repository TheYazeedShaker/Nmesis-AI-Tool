'use client';
import {LiveFrame} from './live-frame';
import * as React from 'react';
import {X} from 'lucide-react';
import {Button,IconButton} from '@/components/ds/button';
import {Dialog} from '@/components/ds/dialog';
import {Field,Input,Select} from '@/components/ds/field';
import {CONFIGURATORS,type Configurator} from '@/lib/configurators';
import {mergePresets,useConfiguratorPresets} from '@/lib/configurator-presets';
import type {LineupCar} from '@/lib/lineup';
import {ConfiguratorStage} from './parts';
import {iframeConfigurator} from './iframe-configurator';
import type {ConfiguratorAdapter} from './configurator';
import {LineupImg,asset} from './lineup-parts';

// One car of a line-up: its name, colour and trim, and its one or two views.
// The live configurator is reached only through the adapter
// (components/editor/configurator.ts): "Use this view" keeps the
// configurator's exact frame (never cropped: nothing is drawn over it
// and its pixel size is the bucket's). When the configurator isn't connected
// to the Studio, it says so, and nothing else is offered.

const MAX_VIEWS=2;

export function LineupCarDialog({car,index,config,onPatch,onClose}:{car:LineupCar;index:number;config:Configurator;onPatch:(patch:Partial<LineupCar>)=>void;onClose:()=>void}){
 const [items,setItems]=React.useState<Configurator[]>(CONFIGURATORS);
 useConfiguratorPresets(list=>setItems(mergePresets(list)));
 const options=items.some(x=>x.url===config.url)?items:[...items,config];
 const [busy,setBusy]=React.useState(''),[error,setError]=React.useState(''),[notice,setNotice]=React.useState('');
 const frame=React.useRef<HTMLIFrameElement>(null);
 const adapter=React.useRef<ConfiguratorAdapter|null>(null);
 const views=car.views,full=views.length>=MAX_VIEWS;

 // Today's configurator behind the adapter; a new car address is a new adapter.
 React.useEffect(()=>{
  const a=iframeConfigurator(()=>frame.current,()=>config.url);
  adapter.current=a;
  return ()=>{a.dispose();if(adapter.current===a)adapter.current=null};
 },[config.url]);

 async function capture(){
  if(full){setError(`Use up to ${MAX_VIEWS} car views.`);return}
  const a=adapter.current;if(!a)return;
  setBusy('capture');setError('');setNotice('');
  try{
   const shot=await a.capture();
   onPatch({views:[...views,{id:shot.id,label:shot.view||'Configurator view'}]});
   setNotice('View added: the exact frame from the configurator. Give it a descriptive label below.');
  }catch(e){setError((e as Error).message)}
  finally{setBusy('')}
 }

 return <Dialog open wide onClose={onClose} title={`${car.name} · references`} footer={<Button kind="primary" onClick={onClose}>Done</Button>}>
  <div className="ds-stack">
   <p className="ds-help">Car {index+1}. The first view sets this car’s angle. Add an optional second view for detail accuracy.</p>
   {error&&<p className="ds-error" role="alert">{error}</p>}
   {notice&&<p className="ds-help" role="status">{notice}</p>}
   <Field label="Car name"><Input value={car.name} onChange={e=>onPatch({name:e.target.value})} maxLength={100}/></Field>
   <Field label="Colour and trim" help="Optional notes; the views show the rest."><Input value={car.finish} onChange={e=>onPatch({finish:e.target.value})} placeholder="As shown in the configurator · optional notes" maxLength={200}/></Field>
   <Field label="Configurator">
    <Select value={config.url} disabled={!!busy} onChange={e=>{const c=options.find(x=>x.url===e.target.value);if(c)onPatch({name:c.name,configurator:c.url,views:[],finish:''})}}>{options.map(x=><option key={x.url} value={x.url}>{x.name}</option>)}</Select>
   </Field>
   <ConfiguratorStage frame={0} frames={0} onFrame={()=>undefined} onCapture={()=>void capture()} capturing={busy==='capture'}>
    <LiveFrame frameRef={frame} url={config.url} name={config.name}/>
   </ConfiguratorStage>
   <p className="ds-help">Set the colour, trim and angle in the configurator, then Use this view. Keep the same colour and trim in both views.</p>
   <section className="ds-stack" aria-label="Views">
    <p className="ds-label">{views.length} / {MAX_VIEWS} views</p>
    {views.length?<ol className="editor-lineup">{views.map((v,j)=><li key={v.id} className="editor-lineup-car">
     <span className="editor-lineup-thumb"><LineupImg src={asset(v.id)} alt={`Car reference ${j+1}`}/></span>
     <Field label={j?'Detail reference':'Primary angle'}><Input value={v.label} onChange={e=>onPatch({views:views.map(x=>x.id===v.id?{...x,label:e.target.value}:x)})} maxLength={100}/></Field>
     {j>0&&<Button size="sm" kind="quiet" onClick={()=>onPatch({views:[v,...views.filter(x=>x.id!==v.id)]})}>Use as primary</Button>}
     <IconButton label={`Remove view ${j+1}`} size="sm" disabled={!!busy} onClick={()=>onPatch({views:views.filter(x=>x.id!==v.id)})}><X aria-hidden="true"/></IconButton>
    </li>)}</ol>
    :<p className="ds-help">Use your preferred angle first. Add a second view only to clarify this car’s details.</p>}
   </section>
  </div>
 </Dialog>;
}
