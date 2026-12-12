'use client';
import * as React from 'react';
import {Lock} from 'lucide-react';
import {Radio,RadioGroup} from '@/components/ds/field';
import {credits as creditWords} from '@/lib/ds/words';
import {SettingsSection} from './parts';

// Key visual's Quality (owner, 2026-12-12): 1K, 2K, 4K or 8K, each with its credits. The image is made at
// 1K (1536 × 864), 2K or 4K; 8K is made at 4K and then enlarged to 8K by the Studio's existing upscale
// (app/api/topaz/jobs), so it costs both. An option the plan doesn't include stays visible with a lock and
// why (rule 20). Styles: app/editor.css (.editor-quality-*).

export type Tier='1k'|'2k'|'4k'|'8k';
export const TIERS:readonly Tier[]=['1k','2k','4k','8k'];
/** The size the image is generated at (OpenAI's sizes, lib/image-models.ts OPENAI_IMAGE_SIZES). */
export const TIER_SIZE:Record<Tier,string>={'1k':'1536x864','2k':'2048x1152','4k':'3840x2160','8k':'3840x2160'};
/** The finished picture's long edge: what the plan's largest output allows (lib/accounts/plan.ts maxEdge). */
export const TIER_EDGE:Record<Tier,number>={'1k':1536,'2k':2048,'4k':3840,'8k':7680};
export const TIER_LABEL:Record<Tier,string>={'1k':'1K','2k':'2K','4k':'4K','8k':'8K'};
const HELP:Record<Tier,string>={'1k':'Quickest. Good for trying ideas.','2k':'Sharp. Good for screens and social.','4k':'Fine detail for large formats.','8k':'Made in 4K, then enlarged to 8K. Takes a few minutes more.'};
/** The quality a saved image was made at (a refinement keeps it). */
export const tierOfSize=(size?:string):Tier=>size===TIER_SIZE['4k']?'4k':size===TIER_SIZE['1k']?'1k':'2k';

export function OutputQuality({value,onChange,costs,locked,disabled}:{value:Tier;onChange:(t:Tier)=>void;
 /** Each option's credits for one image, or null while unknown. */costs:Record<Tier,number|null>;
 /** Why an option isn't on the plan, in words; absent when it is. */locked:Partial<Record<Tier,string>>;disabled?:boolean}){
 const name=`kv-tier-${React.useId().replace(/[^a-zA-Z0-9]/g,'')}`;
 return <SettingsSection title="Quality" section="format">
  <RadioGroup legend="Quality" legendHidden className="editor-quality">
   {TIERS.map(t=>{const lock=locked[t],cost=costs[t];
    return <Radio key={t} name={name} value={t} checked={value===t} disabled={disabled||!!lock} onChange={()=>onChange(t)}
     label={<span className="editor-quality-label"><span className="kv-tier-name">{lock&&<Lock aria-hidden="true"/>}{TIER_LABEL[t]}</span>{typeof cost==='number'&&!lock&&<span className="ds-muted">{creditWords(cost)}</span>}</span>}
     help={lock||HELP[t]}/>})}
  </RadioGroup>
 </SettingsSection>;
}
