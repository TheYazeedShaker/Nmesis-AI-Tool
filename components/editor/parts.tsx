'use client';
import * as React from 'react';
import {AlertCircle,Camera,Check,Coins,FolderInput,Folder as FolderIcon,Image as ImageIcon,Inbox,KeyRound,RotateCw} from 'lucide-react';
import {Button} from '@/components/ds/button';
import {Badge} from '@/components/ds/feedback';
import {Dialog} from '@/components/ds/dialog';
import {DropZone} from '@/components/ds/drop-zone';
import {Field,Input,Radio,RadioGroup,Select,Slider,Textarea} from '@/components/ds/field';
import {InspectorSection,type InspectorSectionId} from '@/components/ds/inspector';
import {credits as creditWords,OWN_KEY_USED,usedOwnKey} from '@/lib/ds/words';
import {useCredits} from '@/components/credits';
import type {CreditProvider} from '@/lib/credits/pricing';
import type {ConfiguratorChoice,ConfiguratorOptions} from './configurator';
import {useConfiguratorPresets} from '@/lib/configurator-presets';
import {CarPicture} from '@/components/workspace/car-picture';

// The pieces of the one editor (Phase 3 group 2): the settings panel's
// sections, the version history, Save to project and the cost line.

export type Quality='standard'|'high';
export const QUALITY_LABEL:Record<Quality,string>={standard:'Standard',high:'High detail'};

/** The credit cost before an action ("· 4 credits") or what a result used; work on the company's own
 *  AI key says so instead of "Used 0 credits" (lib/ds/words.ts). */
export function CostBadge({credits,used,provider}:{credits:number|null;used?:boolean;provider?:CreditProvider}){
 const o=useCredits();
 if(credits===null)return null;
 if(used&&usedOwnKey(o,provider,credits))return <Badge icon={<KeyRound aria-hidden="true"/>}>{OWN_KEY_USED}</Badge>;
 return <Badge icon={<Coins aria-hidden="true"/>}>{used?`Used ${creditWords(credits)}`:creditWords(credits)}</Badge>;
}

/** What Generate will use, live, just above it: the credits (× how many), or the company's own-key words. */
export function CostLine({cost,count=1,unit=null,own=null}:{cost:number|null;count?:number;unit?:number|null;own?:string|null}){
 return <p className="editor-cost-line" aria-live="polite">{own?own:cost===null?'The credits show here once the price is known.':<>This will use <b>{creditWords(cost)}</b>{count>1&&typeof unit==='number'?<> ({count} × {creditWords(unit)})</>:null}.</>}</p>;
}

/** A section of the tool's right panel (docs/right-panel-rules.md, "Tool pages"): `section` places it in the
 *  shared order (inputs, prompt, format, style, the tool's own, advanced) and `fold` makes it fold. Without
 *  `section` it is a titled group inside a section (sections are never nested, rule 11). */
export function SettingsSection({title,children,section,fold}:{title:string;children:React.ReactNode;section?:InspectorSectionId;fold?:'open'|'closed'}){
 const id=React.useId().replace(/[^a-zA-Z0-9]/g,'')+'-t';
 if(section)return <InspectorSection section={section} title={title} fold={fold}>{children}</InspectorSection>;
 return <div className="editor-group" role="group" aria-labelledby={id}><h3 className="editor-group-title" id={id}>{title}</h3>{children}</div>;
}

/** One row of the settings panel's grid that is not a single Field (a switch with
 *  its options): the label in the label column, the controls and their help in the
 *  field column (app/design-system.css, .ds-settings-row). `htmlFor` ties the label
 *  to the one control it names. */
export function SettingsRow({label,htmlFor,className,children}:{label:React.ReactNode;htmlFor?:string;className?:string;children:React.ReactNode}){
 return <div className={className?`ds-settings-row ${className}`:'ds-settings-row'}>
  {htmlFor?<label className="ds-label" htmlFor={htmlFor}>{label}</label>:<span className="ds-label">{label}</span>}
  {children}
 </div>;
}

/** Car, colour, trim and view. With today's configurator the colour, trim and
 *  view are chosen inside it (`controlsInEditor` false); with remote control
 *  they are set from here. */
export function CarSettings({cars,car,onCar,options,state,onColour,onTrim,onView,controlsInEditor,idPrefix='car',title='Car',children}:{
 cars:string[];car:string;onCar:(c:string)=>void;options:ConfiguratorOptions;state:{colour?:string;trim?:string;view?:string};
 onColour:(id:string)=>void;onTrim:(id:string)=>void;onView:(id:string)=>void;controlsInEditor:boolean;idPrefix?:string;
 /** "Car and view": the page's own view controls follow the car, in the same section. */title?:string;children?:React.ReactNode}){
 return <SettingsSection title={title} section="inputs">
  <CarChoicePicture car={car}/>
  <Field label="Car"><Select value={car} onChange={e=>onCar(e.target.value)}>{cars.map(c=><option key={c}>{c}</option>)}</Select></Field>
  {controlsInEditor&&options.colours.length>0&&<fieldset className="ds-choices editor-swatches"><legend className="ds-label">Colour</legend>
   <div className="editor-swatch-list">{options.colours.map(c=><label key={c.id} className="editor-swatch" title={c.name}><input className="editor-choice-input" type="radio" name={`${idPrefix}-colour`} checked={state.colour===c.id} onChange={()=>onColour(c.id)}/><span className="editor-swatch-chip" style={{background:c.swatch}} aria-hidden="true"/><span className="ds-sr-only">{c.name}</span></label>)}
    <span className="ds-help editor-swatch-name">{options.colours.find(c=>c.id===state.colour)?.name||'Choose a colour'}</span></div>
  </fieldset>}
  {controlsInEditor&&options.trims.length>0&&<Field label="Trim"><Select value={state.trim} onChange={e=>onTrim(e.target.value)}>{options.trims.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>}
  {controlsInEditor&&options.views.length>0&&<ChoiceChips legend="View" name={`${idPrefix}-view`} choices={options.views} value={state.view} onChange={onView}/>}
  {!controlsInEditor&&!children&&<p className="ds-help">Choose the colour, trim and view in the configurator, then press Use this view.</p>}
  {children}
 </SettingsSection>;
}

/** A group of chips (one choice). Like every group of choices (.ds-choices), its legend sits above the
 *  chips, which wrap. A few choices with long words (Layout: "Match inspiration", "Hero + supporting") share
 *  each line equally across the panel and wrap when they don't fit (app/editor.css); many short choices (a
 *  car's views) keep their own widths. */
export const chipsNeedRow=(choices:readonly {name:string}[])=>choices.length<=4&&choices.reduce((n,c)=>n+c.name.length,0)>18;
export function ChoiceChips({legend,name,choices,value,onChange}:{legend:string;name:string;choices:ConfiguratorChoice[];value?:string;onChange:(id:string)=>void}){
 return <fieldset className="ds-choices editor-chips" data-row={chipsNeedRow(choices)||undefined}><legend className="ds-label">{legend}</legend>
  <div className="editor-chip-list">{choices.map(c=><label key={c.id} className="editor-chip"><input className="editor-choice-input" type="radio" name={name} checked={value===c.id} onChange={()=>onChange(c.id)}/><span>{c.name}</span></label>)}</div>
 </fieldset>;
}

export function PromptSettings({label='Scene',value,onChange,placeholder,max=600,inspiration=true,onInspiration,section='prompt',children}:{label?:string;value:string;onChange:(v:string)=>void;placeholder?:string;max?:number;inspiration?:boolean;onInspiration?:(file:File)=>unknown;
 /** Where it sits: the panel's Prompt section, or (undefined) a group inside another section. */section?:InspectorSectionId;
 /** Under the prompt: sample prompts ("Try an example", rule 17). */children?:React.ReactNode}){
 return <SettingsSection title="Prompt" section={section}>
  <Field label={label} count={{value:value.length,max}}><Textarea value={value} onChange={e=>onChange(e.target.value.slice(0,max))} rows={4} placeholder={placeholder}/></Field>
  {/* The tools' own references are components/editor/reference-list.tsx; this preview (the gallery) takes a picture only when given onInspiration. */}
  {children}
  {inspiration&&<DropZone name="reference picture" label="Drop, paste or upload a reference picture" hint="Optional" onFile={onInspiration} disabled={!onInspiration}/>}
 </SettingsSection>;
}

/** costs: the price of each choice when it is known before an estimate (null: priced by the estimate). */
export function QualitySettings({value,onChange,costs,children}:{value:Quality;onChange:(q:Quality)=>void;costs?:Record<Quality,number|null>;/** What else belongs with quality: how many. */children?:React.ReactNode}){
 return <SettingsSection title="Quality" section="format">
  <RadioGroup legend="Quality" className="editor-quality">
   {(['standard','high'] as Quality[]).map(q=><Radio key={q} name="quality" checked={value===q} onChange={()=>onChange(q)} label={<span className="editor-quality-label">{QUALITY_LABEL[q]}{typeof costs?.[q]==='number'&&<span className="ds-muted">{creditWords(costs[q] as number)}</span>}</span>} help={q==='standard'?'Quicker; good for trying ideas.':'Sharper details for the final.'}/>)}
  </RadioGroup>
  {children}
 </SettingsSection>;
}

export function LengthSettings({value,onChange,choices}:{value:number;onChange:(v:number)=>void;choices:number[]}){
 return <Field label="Length"><Select value={String(value)} onChange={e=>onChange(Number(e.target.value))}>{choices.map(s=><option key={s} value={s}>{s} seconds</option>)}</Select></Field>;
}

export type Version={id:string;n:number;src?:string;quality:Quality;used:number|null;at:string;status:'ready'|'working'|'failed';label?:string;
 /** Who it was billed through: work on the company's own AI key reads "Your AI key, no credits". */provider?:CreditProvider;
 /** While it is being made: the provider's step in words, 0–1 when known, the credits held. */stage?:string;progress?:number;held?:number;
 /** False when this version can no longer be cancelled (e.g. the render has started). */cancellable?:boolean};
/** A failed version says "nothing used" only when that is known: work a provider accepted can be charged even if it fails. */
export const failedWords=(used:number|null)=>used===0?'Didn’t finish · nothing used':used&&used>0?`Didn’t finish · used ${creditWords(used)}`:'Didn’t finish';
/** The history of versions under the canvas: newest first, each with what it used. */
export function VersionHistory({versions,current,onPick,onCancel}:{versions:Version[];current:string|null;onPick:(id:string)=>void;onCancel?:(id:string)=>void}){
 if(!versions.length)return <p className="ds-muted editor-history-empty">Your versions appear here, newest first.</p>;
 return <div className="editor-history" role="list" aria-label="Versions">
  {versions.map(v=><div key={v.id} role="listitem" className="editor-version" data-current={v.id===current||undefined}>
   <button type="button" className="editor-version-pick" onClick={()=>onPick(v.id)} aria-current={v.id===current||undefined}>
    <span className="editor-version-thumb" aria-hidden="true">
     {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
     {v.src?<img src={v.src} alt="" loading="lazy"/>:v.status==='working'?<RotateCw className="spin"/>:<ImageIcon/>}
    </span>
    <span className="editor-version-meta"><b className="editor-version-title" title={v.label||`Version ${v.n}`}>{v.label||`Version ${v.n}`}</b><span className="ds-muted">{QUALITY_LABEL[v.quality]} · {v.at}</span></span>
   </button>
   {v.status==='working'?<div className="editor-version-progress" role="status"><span>{v.stage||'In progress'}{typeof v.progress==='number'?` · ${Math.round(v.progress*100)}%`:''}</span>
     <span className="ds-progress" data-indeterminate={typeof v.progress!=='number'||undefined}><span className="ds-progress-bar" style={{transform:`scaleX(${v.progress??0.3})`}}/></span>
     <span className="editor-row">{typeof v.held==='number'&&<span>{creditWords(v.held)} held</span>}{onCancel&&v.cancellable!==false&&<Button size="sm" kind="quiet" onClick={()=>onCancel(v.id)}>Cancel</Button>}</span></div>:v.status==='failed'?<Badge kind="bad">{failedWords(v.used)}</Badge>:<CostBadge credits={v.used} used provider={v.provider}/>}
  </div>)}
 </div>;
}

export type ProjectFolder={id:string;name:string;parentId:string|null};
/** Save to project: the work goes into one of the company's folders. */
export function SaveToProject({folders,folderId,onSave,disabled}:{folders:ProjectFolder[];folderId:string|null;onSave:(id:string|null)=>void;disabled?:boolean}){
 const [open,setOpen]=React.useState(false);
 const current=folders.find(f=>f.id===folderId);
 return <>
  <Button size="sm" kind={current?'quiet':'secondary'} disabled={disabled} icon={current?<FolderIcon aria-hidden="true"/>:<FolderInput aria-hidden="true"/>} onClick={()=>setOpen(true)}>{current?current.name:'Save to project'}</Button>
  <Dialog open={open} onClose={()=>setOpen(false)} title="Save to project">
   <ul className="workspace-list workspace-move-list" aria-label="Folders">
    {folders.map(f=><li key={f.id}><button type="button" className="ds-menu-item" aria-current={f.id===folderId||undefined} onClick={()=>{setOpen(false);onSave(f.id)}}><FolderIcon aria-hidden="true"/><span className="ds-truncate" title={f.name}>{f.parentId?`${folders.find(p=>p.id===f.parentId)?.name} / `:''}{f.name}</span>{f.id===folderId&&<Check aria-label="Current"/>}</button></li>)}
    <li><button type="button" className="ds-menu-item" onClick={()=>{setOpen(false);onSave(null)}}><Inbox aria-hidden="true"/>Not in a folder</button></li>
   </ul>
  </Dialog>
 </>;
}

/** "Use this view" in the panel's car inputs (Key visual, Swap), with what stopped it right under it: the
 *  company's views for the day or the minute used up, the configurator not connected, a car not in the Studio.
 *  The button stays: a refusal never removes it (owner, 2026-12-03). The sentence is tied to the button
 *  (aria-describedby) and read out when it appears (role="alert"). */
export function UseThisView({onClick,busy,disabled,error}:{onClick:()=>void;busy?:boolean;disabled?:boolean;error?:string}){
 const id=React.useId();
 return <>
  <div className="editor-row"><Button size="sm" icon={<Camera aria-hidden="true"/>} busy={busy} disabled={disabled} aria-describedby={error?id:undefined} onClick={onClick}>Use this view</Button></div>
  {error&&<p className="ds-error" role="alert" id={id} data-use-view-error=""><AlertCircle aria-hidden="true"/>{error}</p>}
 </>;
}

/** The configurator in the canvas: the live frame, a turn slider when the car
 *  has frames, and Use this view (capture) where it is given `onCapture`. Key visual and Swap leave it out:
 *  their Use this view is in the panel's car inputs (docs/right-panel-rules.md, tool pages), never twice. */
export function ConfiguratorStage({frame,frames,onFrame,onCapture,capturing,captureError,children}:{frame:number;frames:number;onFrame:(f:number)=>void;onCapture?:()=>void;capturing?:boolean;/** What stopped Use this view, said right under it (the button stays). */captureError?:string;children:React.ReactNode}){
 const errorId=React.useId();
 return <div className="editor-configurator">
  <div className="editor-configurator-frame">{children}</div>
  {(frames>0||onCapture)&&<div className="editor-configurator-bar">
   {frames>0&&<label className="editor-turn"><span className="ds-label">Turn</span><Slider value={frame} onValueChange={onFrame} min={0} max={frames-1} format={v=>`${Math.round(v/(frames)*360)}°`} aria-label="Turn the car"/></label>}
   {onCapture&&<Button kind="primary" busy={capturing} icon={<Camera aria-hidden="true"/>} aria-describedby={captureError?errorId:undefined} onClick={onCapture}>Use this view</Button>}
  </div>}
  {onCapture&&captureError&&<p className="ds-error" role="alert" id={errorId} data-use-view-error=""><AlertCircle aria-hidden="true"/>{captureError}</p>}
 </div>;
}

export function NameField({value,onChange}:{value:string;onChange:(v:string)=>void}){
 return <label className="editor-name"><span className="ds-sr-only">Name</span><Input value={value} onChange={e=>onChange(e.target.value)} maxLength={100}/></label>;
}

/** The chosen car's real picture over the car picker: the same small thumbnail Home shows (the configurator's opening frame). */
function CarChoicePicture({car}:{car:string}){
 const presets=useConfiguratorPresets();
 const picture=presets.find(c=>c.name===car)?.picture;
 return <CarPicture src={picture} className="editor-car-picture"/>;
}
