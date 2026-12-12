'use client';
import * as React from 'react';
import {Field,Radio,RadioGroup,Select} from '@/components/ds/field';
import {providerNames,useAccount} from '@/components/studio-account';
import {SettingsSection,type Quality} from '@/components/editor/parts';
import {credits as creditWords} from '@/lib/ds/words';
import {GEMINI_IMAGE_MODELS,OPENAI_IMAGE_MODELS,geminiImageModel,openaiImageModel,type ImageProvider} from '@/lib/image-models';
import {ENGINE_LABEL,imageModelLabel} from '@/lib/provider-words';
import {googleImageCost,openaiImageCost} from '@/lib/credits/words';
import type {CostKey,CreditProvider} from '@/lib/credits/pricing';
import type {CreditOverview} from '@/lib/credits/usage';

// The key-visual editor's engine settings and prices (Phase 3 group 2). The
// same choices as the old screen's ImageGenerationSettings, on the design
// system's native controls (they work inside the phone settings sheet), with
// the same F-050 words: a client without its own keys sees plain names.

/** Quality maps onto the two output sizes every engine offers: 2K and 4K. */
export const QUALITY_SIZE:Record<Quality,string>={standard:'2048x1152',high:'3840x2160'};
export const qualityOfSize=(size:string):Quality=>size===QUALITY_SIZE.high?'high':'standard';

/** The price key of one image. */
export function imageCostKey(provider:ImageProvider,model:string,size:string):CostKey{
 if(provider==='openai')return openaiImageCost(size);
 return googleImageCost(model,size);
}
/** Credits for one action before it starts: 0 with the company's own key, null when unknown. */
export function priceOf(o:CreditOverview|null,key:CostKey|null,provider:CreditProvider):number|null{
 if(!o||!key)return null;
 if(o.billing[provider]==='own key')return 0;
 const n=o.prices[key];
 return typeof n==='number'?n:null;
}

/** Standard / High detail with each one's price; plain radios when a price is unknown. */
export function VisualsQuality({value,onChange,costs,highAllowed,disabled,children}:{value:Quality;onChange:(q:Quality)=>void;costs:Record<Quality,number|null>;highAllowed:boolean;disabled?:boolean;children?:React.ReactNode}){
 const names=providerNames(useAccount());
 const name=`kv-quality-${React.useId().replace(/[^a-zA-Z0-9]/g,'')}`;
 return <SettingsSection title="Quality" section="format">
  <RadioGroup legend="Quality" className="editor-quality">
   {(['standard','high'] as Quality[]).map(q=><Radio key={q} name={name} checked={value===q} disabled={disabled||(q==='high'&&!highAllowed)} onChange={()=>onChange(q)}
    label={<span className="editor-quality-label">{q==='standard'?'Standard':'High detail'}{typeof costs[q]==="number"&&<span className="ds-muted">{creditWords(costs[q] as number)}</span>}</span>}
    help={q==='standard'?'2K. Quicker; good for trying ideas.':highAllowed?'4K. Sharper details for the final.':names?'This model makes up to 2K. Choose another under Advanced for 4K.':'Up to 2K for this version.'}/>)}
  </RadioGroup>
  {children}
 </SettingsSection>;
}

/** Engine, model, exact output size and, for new work, how many. */
export function VisualsEngine({provider,model,size,count,disabled,onProvider,onModel,onSize,onCount}:{provider:ImageProvider;model:string;size:string;count?:number;disabled?:boolean;onProvider:(p:ImageProvider)=>void;onModel:(m:string)=>void;onSize:(s:string)=>void;onCount?:(n:number)=>void}){
 const names=providerNames(useAccount());
 const engine=(p:ImageProvider,named:string)=>names?named:ENGINE_LABEL[p];
 const modelName=(id:string,named:string)=>names?named:imageModelLabel(id);
 const models:{id:string;label:string}[]=provider==='openai'?[...OPENAI_IMAGE_MODELS]:[...GEMINI_IMAGE_MODELS];
 const suffix=()=>provider==='google'?' · up to 4K':'';
 const plain=provider==='google'?'Recommended for precise car details and close matches to your references. 1K, 2K and 4K are resolution tiers; actual dimensions are saved with each image.':'Detailed visuals and precise area edits. Output dimensions are saved with each image.';
 const named=provider==='google'?geminiImageModel(model).description+' Uses your Google account. References are prepared automatically; larger sets upload securely to Google. 1K, 2K and 4K are resolution tiers; actual dimensions are saved with each image.':openaiImageModel(model).description+' Uses your OpenAI connection. Output dimensions are saved with each image.';
 return <div className="ds-stack">
  <Field label={names?'Image generator':'Image engine'}><Select value={provider} disabled={disabled} onChange={e=>onProvider(e.target.value as ImageProvider)}>
   <option value="openai">{engine('openai','ChatGPT / OpenAI')}</option><option value="google">{engine('google','Google · Nano Banana')}</option>
  </Select></Field>
  <Field label={names?'Image model':'Model'} help={names?named:plain}><Select value={model} disabled={disabled} onChange={e=>onModel(e.target.value)}>
   {models.map(m=><option key={m.id} value={m.id}>{modelName(m.id,m.label)}{suffix()}</option>)}
  </Select></Field>
  <Field label="Output size"><Select value={size} disabled={disabled} onChange={e=>onSize(e.target.value)}>
   {provider==='openai'?<option value="1536x864">Preview · 1536 × 864</option>:<option value="1024x576">1K · landscape</option>}
   <option value="2048x1152">2K · landscape</option>
   <option value="3840x2160">{provider==='openai'?'4K · 3840 × 2160':'4K · landscape'}</option>
  </Select></Field>
  {onCount&&<Field label="Visuals"><Select value={String(count)} disabled={disabled} onChange={e=>onCount(Number(e.target.value))}><option value="1">1 visual</option><option value="3">3 visuals</option></Select></Field>}
 </div>;
}

/** Reads a captured picture into a data URL, the form the rest of the flow keeps a car reference in. */
export function blobToDataUrl(blob:Blob):Promise<string>{
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('The captured picture could not be read.'));
  reader.onerror=()=>reject(new Error('The captured picture could not be read.'));
  reader.readAsDataURL(blob);
 });
}
