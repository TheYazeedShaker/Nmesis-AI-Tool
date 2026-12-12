'use client';
import * as React from 'react';
import {Link2,Lock,Maximize2,Upload,X} from 'lucide-react';
import {Button} from '@/components/ds/button';
import {DropZone,IMAGE_ACCEPT} from '@/components/ds/drop-zone';
import {Input} from '@/components/ds/field';
import {ReferenceCredit} from '@/components/references/references-panel';
import {AskNmesis,PLAN_ENDED_CHIP,hasFeature,planEnded,useAccount} from '@/components/studio-account';
import {upsellWords} from '@/lib/ds/words';
import type {TrayItem} from '@/lib/reference-tray';
import {SettingsSection} from './parts';

// Key visual's one reference (owner, 2026-12-12): the picture whose look the visual takes, in one slot that a
// new picture replaces. Three ways in, all visible: drop or browse (and Ctrl/Cmd+V, here or anywhere on the
// screen: the page listens), and a link to any image or page (Pinterest, Behance…; app/api/pinterest). The
// picture opens full screen (the page's viewer). Nothing is picked for the person. Styles:
// app/key-visual/editor-visuals.css (.kv-ref-*), app/inputs.css (.editor-pin-*).

export const LINK_PLACEHOLDER='Paste an image link (Pinterest, Behance or any page)';

export function KeyVisualReference({item,onFile,onRemove,onOpen,link,onLink,onAddLink,linking,busy,error,linkError,disabled}:{
 /** The reference, or null. */item:TrayItem|null;
 onFile:(file:File)=>unknown;onRemove:()=>void;
 /** Opens the picture full screen. */onOpen:()=>void;
 link:string;onLink:(value:string)=>void;onAddLink:(value:string)=>void;
 /** The link is being read. */linking?:boolean;
 /** An upload in progress ("Uploading…"), or ''. */busy?:string;
 error?:React.ReactNode;linkError?:React.ReactNode;disabled?:boolean;
}){
 const account=useAccount(),linksAllowed=hasFeature(account,'studio.pinterest');
 const file=React.useRef<HTMLInputElement>(null),auto=React.useId().replace(/[^a-zA-Z0-9]/g,'');
 const field=`kvlink${auto}`,helpId=`${field}-help`,errorId=`${field}-error`;
 const off=!!disabled||!!busy,linkOff=off||!linksAllowed||!!linking;
 const add=(value:string)=>{if(!linkOff&&value.trim())onAddLink(value.trim())};
 return <SettingsSection title="Reference" section="inputs">
  <p className="ds-help">The look you want: the place, the light, the framing. Generate needs one picture.</p>
  {item
   ?<div className="kv-ref">
    <button type="button" className="kv-ref-open" onClick={onOpen} aria-label={`View the reference full screen: ${item.name}`} title="View full screen">
     {/* eslint-disable-next-line @next/next/no-img-element -- a provider's hotlinked photo or a private picture on a signed link */}
     <img src={item.thumb||item.src} alt="" decoding="async"/>
     <span className="kv-ref-hint" aria-hidden="true"><Maximize2/>Full screen</span>
    </button>
    <span className="kv-ref-meta"><span className="ds-truncate" title={item.name}>{item.name}</span>{item.credit&&<ReferenceCredit credit={item.credit}/>}</span>
    {busy&&<p className="ds-help" role="status">{busy}</p>}
    <span className="kv-ref-actions">
     <Button size="sm" icon={<Upload aria-hidden="true"/>} busy={!!busy} disabled={!!disabled} onClick={()=>file.current?.click()}>Replace</Button>
     <Button size="sm" kind="quiet" icon={<X aria-hidden="true"/>} disabled={off} onClick={onRemove}>Remove</Button>
    </span>
   </div>
   :<DropZone name="reference picture" label="Drop a picture, browse, or paste one" hint="PNG, JPEG or WebP · up to 40 MB" onFile={onFile} busy={busy||false} error={error} disabled={!!disabled}/>}
  {item&&error&&<p className="ds-error" role="alert">{error}</p>}
  <input ref={file} hidden type="file" accept={IMAGE_ACCEPT} aria-label="Choose a reference picture" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)onFile(f)}}/>
  <div className="ds-field">
   <label className="ds-label" htmlFor={field}>Image link</label>
   <div className="editor-pin-link">
    <Input id={field} type="url" inputMode="url" value={link} disabled={off||!linksAllowed} placeholder={LINK_PLACEHOLDER} autoComplete="off"
     aria-describedby={linkError&&linksAllowed?errorId:helpId} aria-invalid={linkError&&linksAllowed?true:undefined}
     onChange={e=>onLink(e.target.value)}
     onPaste={e=>{const text=e.clipboardData.getData('text').trim();if(!link.trim()&&/^https:\/\/\S+$/i.test(text)){e.preventDefault();onLink(text);add(text)}}}
     onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add(link)}}}/>
    <Button size="sm" icon={<Link2 aria-hidden="true"/>} busy={linking} disabled={off||!linksAllowed||!link.trim()} onClick={()=>add(link)}>Add</Button>
   </div>
   {!linksAllowed&&account
    ?<p className="editor-pin-upsell" id={helpId}><Lock aria-hidden="true"/>{planEnded(account)?PLAN_ENDED_CHIP:upsellWords(account.upsell['studio.pinterest'])}<span aria-hidden="true">·</span><AskNmesis feature="studio.pinterest" ended={planEnded(account)}/></p>
    :linkError?<p className="ds-error" id={errorId} role="alert">{linkError}</p>
    :<p className="ds-help" id={helpId} aria-live="polite">{linking?'Finding the picture…':'A link to a picture, or to a page that shows one. It replaces the reference.'}</p>}
  </div>
 </SettingsSection>;
}
