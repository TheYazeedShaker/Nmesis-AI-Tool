'use client';
import * as React from 'react';
import {Clapperboard,Film,ImageIcon,Layers,Replace} from 'lucide-react';
import {EditorLayout,GenerateButton,GenerateNotice,type GenerateBlocker} from '@/components/ds/editor';
import {InspectorSection} from '@/components/ds/inspector';
import {ToastSlot} from '@/components/ds/toast';
import type {StudioPage} from '@/components/studio-topbar';
import {KEY_VISUAL_HREF} from '@/components/studio-topbar';
import {providerNames,useAccount} from '@/components/studio-account';
import {useCredits} from '@/components/credits';
import type {AccountSummary} from '@/lib/accounts/summary';
import type {CreditOverview} from '@/lib/credits/usage';
import type {CreditProvider} from '@/lib/credits/pricing';
import {credits as creditWords,dayDate} from '@/lib/ds/words';

// The one editor for all five tools (Phase 3 group 2, the approved
// wireframe): the canvas or preview in the middle with the version history
// under it, the right panel (docs/right-panel-rules.md) with the tool's name
// and the credit balance in its header, its settings in the shared order
// (Inputs, Prompt, the few choices, the tool's own, Advanced folded) and a
// sticky Generate with its credit cost, Save to project in the canvas bar.
// Below 1024 px the panel is a bottom sheet over a Settings and Generate bar. Its toasts'
// safe corner (components/ds/toast.tsx, the rule) is the top right of the stage:
// over the picture, the car view or the film, which every tool shows first,
// never the settings and Generate, the canvas bar (Save, Download), the
// actions under the picture or the versions strip.

export type EditorTool='visuals'|'lineup'|'films'|'swap'|'storyboard';
export const EDITOR_TOOLS:{id:EditorTool;label:string;href:string;icon:React.ReactNode}[]=[
 {id:'visuals',label:'Key visual',href:KEY_VISUAL_HREF,icon:<ImageIcon/>},
 {id:'lineup',label:'Line-up',href:'/lineup',icon:<Layers/>},
 {id:'films',label:'Film',href:'/films',icon:<Film/>},
 {id:'swap',label:'Swap',href:'/swap',icon:<Replace/>},
 {id:'storyboard',label:'Story',href:'/storyboard',icon:<Clapperboard/>},
];
export const toolPage=(t:EditorTool):StudioPage=>t;
export type {GenerateBlocker};
export const LOADING_HOLD_MS=3000;

/** Why Generate cannot run, the same in every tool: the account first (no
 *  plan, plan ended, only looking), then the tool's own reason (no AI set up),
 *  then credits. The words never name a provider (F-050). */
export function generateBlocker(account:AccountSummary|null,credits:CreditOverview|null,cost:number|null,tool?:GenerateBlocker|null,payer?:CreditProvider):GenerateBlocker|null{
 if(account){
  const w=account.workspace;
  if(!w.open&&w.noPlan)return {title:'Your Studio isn’t part of your plan yet',body:'Ask Nmesis to add it.'};
  if(!w.open)return {title:'Your plan has ended',body:'New work is paused; your library is still here. Ask Nmesis to renew it.'};
  if(account.viewingAs)return {title:'Read-only support view',body:'Generating is off while you view a client’s Studio.'};
  if(account.role==='viewer')return {title:'You can look, not generate',body:'Ask your company’s owner for creator access.'};
 }
 if(tool)return tool;
 const m=credits&&!credits.unlimited?credits.meter:null;
 if(m&&m.level===100&&cost!==0&&!(payer&&credits?.billing[payer]==='own key'))return {title:'No credits left this month',body:`${m.resetsOn?`They reset on ${dayDate(m.resetsOn)||m.resetsOn}. `:''}Ask Nmesis to add a pack.`};
 return null;
}

/** Engine and model choices: only for Nmesis staff and companies with their own
 *  keys (F-050), folded away under Advanced (the panel's last section, folded
 *  until opened). Clients choose Quality only. */
export function Advanced({children,level}:{children:React.ReactNode;/** 3 inside a dialog. */level?:2|3}){
 if(!providerNames(useAccount()))return null;
 return <InspectorSection section="advanced" title="Advanced" fold="closed" level={level}>{children}</InspectorSection>;
}

/** The credit balance in words, for the panel's header and under Generate (rules 16 and 18). */
export function balanceWords(credits:CreditOverview|null,own:boolean):string|null{
 if(own)return 'Your AI key';
 if(!credits)return null;
 if(credits.unlimited)return 'No credit limit';
 return credits.meter?`${creditWords(credits.meter.left)} left`:null;
}

export function EditorScreen({tool,onTool,bar,stage,history,jobs,settings,cost,verb='Generate',busy,disabled,why:toolWhy,onGenerate,note,blocked,payer,loading}:{
 tool:EditorTool;onTool:(t:EditorTool)=>void;
 /** Name, project, the result's own actions (each with its cost). */bar:React.ReactNode;
 stage:React.ReactNode;history:React.ReactNode;jobs?:React.ReactNode;settings:React.ReactNode;
 cost:number|null;verb?:string;busy?:boolean;
 /** Not ready, with no words of its own: prefer `why`. */disabled?:boolean;
 /** Why Generate can't run yet, in words ("Choose a view first"): shown under it; it stays focusable (rule 19). */why?:React.ReactNode;
 onGenerate:()=>void;/** What Generate does, in a line at the end of the settings. */note?:React.ReactNode;
 /** The tool's own reason Generate cannot run (no AI set up for it). */blocked?:GenerateBlocker|null;
 /** Who the work is billed through: with the company's own key, credits never stop it. */payer?:CreditProvider;
 /** The tool's first data is still loading (the frame draws at once; the content when it is ready). */loading?:boolean;
}){
 const credits=useCredits(),why=generateBlocker(useAccount(),credits,cost,blocked,payer);
 // On the company's own AI key, Generate says so instead of "· 0 credits" (lib/ds/words.ts OWN_KEY_TAG).
 const own=!!payer&&credits?.billing[payer]==='own key';
 const balance=balanceWords(credits,own),named=EDITOR_TOOLS.find(t=>t.id===tool);
 // Ctrl or Cmd+Enter (rule 18) runs Generate only when a press would.
 const stopped=!!why||!!toolWhy||!!disabled||!!busy;
 // The content waits for the tool's first answer, never long: after 3 s it shows
 // whatever it has (a status that failed never hides the editor).
 const [late,setLate]=React.useState(false);
 React.useEffect(()=>{if(!loading)return;const t=setTimeout(()=>setLate(true),LOADING_HOLD_MS);return()=>clearTimeout(t)},[loading]);
 // One navigation: the Studio's left navigation (components/shell) replaces the editor's own tool rail; tools open from Home.
 return <EditorLayout loading={!!loading&&!late} name={`editor-${tool}`} tools={[]} tool={tool} onTool={id=>onTool(id as EditorTool)}
  canvasBar={bar}
  canvas={<div className="editor-stage"><div className="editor-stage-main">{stage}<ToastSlot corner="top-right"/></div><div className="editor-stage-history">{history}</div></div>}
  jobs={jobs}
  panelIcon={named?.icon} panelTitle={named?.label} panelMeta={balance}
  notice={why&&<GenerateNotice blocked={why}/>}
  settings={<>{settings}{note&&<p className="ds-help">{note}</p>}</>}
  onRun={()=>{if(!stopped)onGenerate()}}
  generate={<GenerateButton cost={own?'own key':cost} verb={verb} busy={busy} disabled={disabled} why={toolWhy} onGenerate={onGenerate} note={balance} blocked={why}/>}/>;
}
