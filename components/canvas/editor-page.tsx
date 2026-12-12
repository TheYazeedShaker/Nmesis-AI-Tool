'use client';
import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {useRouter,useSearchParams} from 'next/navigation';
import {ArrowLeft,ClockArrowDown,Clock,Copy,Download,ImageOff,Info,Keyboard,Lightbulb,Monitor,Pipette,Redo2,Save,Scissors,Share2,Undo2,Users} from 'lucide-react';
import {Button,IconButton} from '@/components/ds/button';
import {Loading,State} from '@/components/ds/feedback';
import {Menu,MenuItem,MenuSeparator} from '@/components/ds/menu';
import {ToastSlot,useToast} from '@/components/ds/toast';
import {AccountNotices,accountKnown,hasFeature,loadAccount,useAccount} from '@/components/studio-account';
import {Dialog} from '@/components/ds/dialog';
import {AreaEditor} from '@/components/area-editor';
import {useCredits} from '@/components/credits';
import {priceOf} from '@/components/editor/visuals-engine';
import {googleImageCost} from '@/lib/credits/words';
import {MASK_EDIT_MODEL} from '@/lib/image-models';
import {WorkspaceFrame} from '@/components/workspace/frame';
import {SharePanel} from '@/components/share/share-panel';
import {closePanel,dropCarried,isCarrying,setCanvasSink} from '@/components/shell/shell-state';
import {can} from '@/lib/accounts/can';
import {studioFetch} from '@/lib/studio-fetch';
import {credits as creditWords,dateTime} from '@/lib/ds/words';
import type {Visual} from '@/lib/studio';
import {assetSrc,boundsOf,createDoc,drawOrder,duplicateOffset,edit,exportPixelRatio,hiddenIn,lockedIn,pageIndex,readDoc,siblings,type Align,type CanvasAdd,type EditorDoc,type TextLayer} from '@/lib/editor/doc';
import {apply,canRedo,canUndo,end,redo,startHistory,undo,type History} from '@/lib/editor/history';
import {exportFallbackNotice,exportWithFonts,fallbackNotice} from '@/lib/editor/fonts';
import {sortedStops} from '@/lib/editor/colour';
import {editFileName,EDITS_PATH} from '@/lib/editor/save';
import {zipStored} from '@/lib/editor/zip';
import {answerProblem,CANT_OPEN,linkProblem,type CantOpen} from '@/lib/editor/cant-open';
import {viewerHref} from '@/lib/work-ref';
import {loadImage} from './images';
import {loadCanvasFont,useCanvasFonts} from './fonts';
import {TextEditor} from './text-editor';
import {fitTextHeight} from './measure';
import {editorHref} from './open-in-editor';
import {PageStrip} from './page-strip';
import {SaveStatus} from './save-status';
import {DesignPanel,SelectionHeader,type PanelActions} from './design-panel';
import {LayersPanel,type SelectMode} from './layers-panel';
import {ShortcutsDialog} from './shortcuts';
import {InspectorShell,InspectorTabPanel,InspectorTabs,PanelMemory} from '@/components/ds/inspector';
import {personHash} from './recent';
import {VersionHistory,type Version} from './version-history';
import {deviceCopy,useAutosave} from './use-autosave';
import {editedBy,usePresence} from './use-presence';
import type {StageHandle} from './stage';

// The canvas editor (/editor?visual=<id>): a generated picture on a canvas,
// with the shell's Brand, Elements, Text, Photos, Icons and Uploads panels adding to it (a click: the middle of the page; Photos and Icons may also be dragged onto the canvas).
// The design is format v2 (lib/editor/doc.ts): one or more pages of the same
// size, layers by id, pictures by storage key. Every change goes through one
// history of immer patches (lib/editor/history.ts): one undo step per gesture.
// Changes are autosaved as a working draft about 2 s after the last one, with
// the status always in the canvas bar; Save makes a new version of the picture
// (page 1, with every page kept beside it) and never overwrites anything.
// Duplicate: Ctrl/Cmd+D or Alt-drag (a layer), "Duplicate page", and
// "Duplicate design" ("Copy of …" in the same folder; the editor switches to
// the copy in place). Someone else editing the design opens it read only with
// "Edit anyway". Phones get a note instead: the editor needs a larger screen.
const CanvasStage=dynamic(()=>import('./stage'),{ssr:false,loading:()=><Loading label="Opening the canvas"><div className="canvas-skeleton"/></Loading>});

function useNarrow(){
 return React.useSyncExternalStore(l=>{const m=window.matchMedia('(max-width: 767px)');m.addEventListener('change',l);return()=>m.removeEventListener('change',l)},()=>window.matchMedia('(max-width: 767px)').matches,()=>false);
}
function useReducedMotion(){
 return React.useSyncExternalStore(l=>{const m=window.matchMedia('(prefers-reduced-motion: reduce)');m.addEventListener('change',l);return()=>m.removeEventListener('change',l)},()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches,()=>true);
}
/** The space the canvas may use, measured. */
function useSize(ref:React.RefObject<HTMLElement|null>){
 const [size,setSize]=React.useState({width:0,height:0});
 React.useEffect(()=>{const el=ref.current;if(!el)return;const ro=new ResizeObserver(([e])=>setSize({width:Math.floor(e.contentRect.width),height:Math.floor(e.contentRect.height)}));ro.observe(el);return()=>ro.disconnect()},[ref]);
 return size;
}
const nextPaint=()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,30))));

/** A picture saved from the editor brings its design; `draft` is the working draft (autosave), newer than both. `layersLost`: it has layers, but they didn't load. */
type Ready={kind:'ready';visual:Visual;design:EditorDoc|null;draft:EditorDoc|null;layersLost?:boolean;
 /** The draft is this device's copy, not yet on the Studio (made offline): autosave sends it at once. */unsent?:boolean};
type Loaded={kind:'loading'}|{kind:'error';problem:CantOpen;detail?:string}|Ready;
/** The design kept beside a picture saved from the editor (edits/<id>.json, any format, read as v2): null when it has none. */
async function loadDesign(id:string):Promise<{design:EditorDoc|null;lost:boolean}>{
 try{
  const r=await studioFetch('/api/edits/'+id,{signal:AbortSignal.timeout(20_000)});
  // 404: no layers kept (an older save), or the original underneath is gone: the picture opens plain.
  if(r.status===404)return {design:null,lost:false};
  const d=await r.json().catch(()=>({})) as {design?:unknown};
  const read=r.ok?readDoc(d.design):null;
  if(read?.ok)return {design:read.doc,lost:false};
  console.warn('[editor] the layers did not open',{status:r.status});
 }catch(e){console.warn('[editor] the layers did not open',{reason:e instanceof Error?e.name:'unknown'})}
 return {design:null,lost:true};
}
/** The working draft (autosave) for this picture, or this device's newer unsent copy; null when there is none. */
async function loadDraft(id:string,mayEdit:boolean):Promise<{doc:EditorDoc|null;unsent:boolean}>{
 if(!mayEdit)return {doc:null,unsent:false};
 let server:{doc:EditorDoc;at:number;rev:number;session?:string}|null=null;
 try{
  const r=await studioFetch(`/api/edits/${id}/draft`,{signal:AbortSignal.timeout(15_000)});
  // {draft:null}: no draft yet (the usual case).
  if(r.ok){const d=await r.json().catch(()=>({})) as {draft?:{doc?:unknown;savedAt?:number;rev?:number;session?:unknown}|null};if(d.draft){const read=readDoc(d.draft.doc);if(read.ok)server={doc:read.doc,at:Number(d.draft.savedAt)||0,rev:Number(d.draft.rev)||0,session:typeof d.draft.session==='string'?d.draft.session:undefined}}}
  else console.warn('[editor] the draft did not open',{status:r.status});
 }catch(e){console.warn('[editor] the draft did not open',{reason:e instanceof Error?e.name:'unknown'})}
 const local=deviceCopy(id,server),read=local?readDoc(local):null;
 return read?.ok?{doc:read.doc,unsent:true}:{doc:server?.doc??null,unsent:false};
}
/** The picture's answer said why it can't be edited (lib/editor/cant-open.ts). */
class Refused extends Error{problem:CantOpen;constructor(problem:CantOpen,detail?:string){super(detail||CANT_OPEN[problem].body);this.problem=problem}}
/** The picture at ?visual=<id>; `attempt` asks again (Try again). `skip`: the editor already moved there itself (a copy made in place). */
function useVisual(id:string|null,attempt:number,mayEdit:boolean,skip:boolean):Loaded{
 const [state,setState]=React.useState<{key:string;loaded:Loaded}>({key:'',loaded:{kind:'loading'}});
 // The load is for one kind of access (a person who may edit also gets their working draft): one made for a viewer
 // is never shown to someone who may edit, so a design never opens without its draft and is then saved over it.
 const bad=linkProblem(id),key=(id||'')+'#'+attempt+(mayEdit?'#edit':'#view');
 React.useEffect(()=>{
  if(bad||!id||skip)return;let live=true;
  studioFetch('/api/visuals/'+id,{signal:AbortSignal.timeout(20_000)})
   .then(async r=>{const d=await r.json().catch(()=>({})) as {visual?:Visual;error?:string};const problem=answerProblem(r.status,d.visual);if(problem)throw new Refused(problem,problem==='other'?d.error:undefined);return d.visual as Visual})
   .then(async v=>{
    // An older picture may not say its size: read it from the picture itself.
    if(!(v.width&&v.height)){const img=await loadImage(v.src);v={...v,width:img.naturalWidth,height:img.naturalHeight}}
    // Saved from the editor: reopen the original underneath with its layers. Any other picture opens plain.
    const [{design,lost},draft]=await Promise.all([v.edit?loadDesign(v.id):Promise.resolve({design:null,lost:false}),loadDraft(v.id,mayEdit)]);
    if(live)setState({key,loaded:{kind:'ready',visual:v,design,draft:draft.doc,unsent:draft.unsent,layersLost:lost}});
   })
   .catch((e:unknown)=>{
    if(!live)return;
    const problem=e instanceof Refused?e.problem:'other';
    // Which case, never the address: enough to tell a bad link from a missing picture in the logs.
    console.warn('[editor] the picture did not open',{problem,reason:e instanceof Error?e.name:'unknown'});
    setState({key,loaded:{kind:'error',problem,detail:e instanceof Refused&&problem==='other'?e.message:undefined}});
   });
  return()=>{live=false};
 },[id,bad,key,mayEdit,skip]);
 if(bad)return {kind:'error',problem:bad};
 return state.key===key?state.loaded:{kind:'loading'};
}

/** Why the editor can't open, in its own words, with the way on (Projects; Try again when a load failed). */
function CantOpenState({problem,detail,onRetry}:{problem:CantOpen;detail?:string;onRetry:()=>void}){
 const words=CANT_OPEN[problem],calm=problem==='pending'||problem==='missing';
 return <div className="canvas-editor canvas-editor-state">
  <State kind={calm?'empty':'error'} icon={problem==='pending'?<Clock/>:problem==='missing'?<ImageOff/>:undefined} title={words.title}
   actions={<>{problem==='other'&&<Button kind="primary" onClick={onRetry}>Try again</Button>}<Link className="ds-btn" href="/library">Go to Projects</Link></>}>
   {detail||words.body}
  </State>
 </div>;
}

export function EditorPage(){
 const params=useSearchParams(),id=params.get('visual'),[attempt,setAttempt]=React.useState(0),narrow=useNarrow(),account=useAccount();
 const mayEdit=can(account,'work.create'),maskEdit=hasFeature(account,'studio.area_edit');
 // Who is asking decides what opens, so nothing opens until the account has answered (at once when it already
 // has; if it can't load, the picture opens view only, as the Studio would allow anyway).
 const [accountIn,setAccountIn]=React.useState(accountKnown);
 React.useEffect(()=>{if(accountIn)return;let live=true;void loadAccount().then(()=>{if(live)setAccountIn(true)});return()=>{live=false}},[accountIn]);
 // "Duplicate design" switches the editor to the copy in place: the address follows, the editor stays.
 const [inPlace,setInPlace]=React.useState<{id:string;ready:Ready}|null>(null);
 const here=!!inPlace&&inPlace.id===id;
 const loaded=useVisual(id,attempt,mayEdit,here||!accountIn);
 const router=useRouter();
 const onSwitched=React.useCallback((copyId:string,ready:Ready)=>setInPlace({id:copyId,ready}),[]);
 // "Back to original": the original opens again, read afresh (its draft holds everything done before the copy).
 const onBack=React.useCallback((originalId:string)=>{const there=editorHref('visual',originalId);if(!there)return;setInPlace(null);setAttempt(n=>n+1);router.replace(there)},[router]);
 // Phones have no editor: no editor panels either, and the navigation is the usual one.
 React.useEffect(()=>{if(narrow)closePanel()},[narrow]);
 const shown:Loaded=here?inPlace.ready:loaded;
 return <WorkspaceFrame current={narrow?'projects':'editor'} bleed={!narrow} notices={<AccountNotices variant="ds"/>}>
  {narrow?<PhoneNote id={id}/>
   :shown.kind==='loading'?<Loading label="Opening your picture" className="canvas-editor"><div className="canvas-skeleton"/></Loading>
   :shown.kind==='error'?<CantOpenState problem={shown.problem} detail={shown.detail} onRetry={()=>setAttempt(n=>n+1)}/>
   :<Editor key={`${attempt}:${shown.visual.id}${shown.design?':layers':''}${mayEdit?':edit':''}`} opened={shown} mayEdit={mayEdit} maskEdit={maskEdit} onRetry={()=>setAttempt(n=>n+1)} onSwitched={onSwitched} onBack={onBack}/>}
 </WorkspaceFrame>;
}

function PhoneNote({id}:{id:string|null}){
 return <div className="canvas-phone-note">
  <State kind="empty" icon={<Monitor/>} title="Edit on a larger screen" actions={<Link className="ds-btn" href={id&&!linkProblem(id)?viewerHref({kind:'visual',id}):'/library'}>Back to the picture</Link>}>
   The editor needs a tablet or a computer to place logos and text precisely. Your picture is safe in Projects.
  </State>
 </div>;
}

const uuid=()=>crypto.randomUUID();
const isMac=()=>typeof navigator!=='undefined'&&/Mac|iP(hone|ad)/.test(navigator.platform||navigator.userAgent);
const HINT_KEY='nmesis.editor.hint.v1';
function hintSeen(){try{return window.localStorage.getItem(HINT_KEY)==='seen'}catch(e){console.warn('[editor] this browser keeps no settings',{reason:e instanceof Error?e.name:'unknown'});return true}}
function rememberHint(){try{window.localStorage.setItem(HINT_KEY,'seen')}catch(e){console.warn('[editor] this browser keeps no settings',{reason:e instanceof Error?e.name:'unknown'})}}

function Editor({opened,mayEdit,maskEdit,onRetry,onSwitched,onBack}:{opened:Ready;mayEdit:boolean;maskEdit:boolean;onRetry:()=>void;onSwitched:(copyId:string,ready:Ready)=>void;onBack:(originalId:string)=>void}){
 const toaster=useToast(),reduced=useReducedMotion(),router=useRouter(),creditInfo=useCredits();
 // Mask edit (owner, 2026-12-12): the picture itself, on Gemini, as on Key visual and Line-up. It makes a new
 // picture, so it is offered before any layers are added, and the editor then opens the new picture.
 const [maskOpen,setMaskOpen]=React.useState(false),[maskBusy,setMaskBusy]=React.useState(false);
 const maskCost=priceOf(creditInfo,googleImageCost(MASK_EDIT_MODEL,'2048x1152'));
 // The picture being edited: the one opened, or the copy "Duplicate design" switched to.
 const [target,setTarget]=React.useState<{visual:Visual;original:Visual|null}>({visual:opened.visual,original:null});
 const visual=target.visual;
 // A design saved from here opens as it was saved; its working draft (autosave) is newer still.
 const [start]=React.useState<EditorDoc>(()=>opened.draft||opened.design||createDoc({id:opened.visual.id,width:opened.visual.width||1,height:opened.visual.height||1}));
 const [history,setHistoryState]=React.useState<History<EditorDoc>>(()=>startHistory(start));
 // The history is changed synchronously through this ref (never inside a state updater), so a change
 // can say what it made (a copy's id) and a refused change can say why at once.
 const live=React.useRef(history);
 const setHistory=React.useCallback((f:(h:History<EditorDoc>)=>History<EditorDoc>)=>{const next=f(live.current);if(next!==live.current){live.current=next;setHistoryState(next)}},[]);
 const doc=history.present;
 const [pageId,setPageId]=React.useState(start.pages[0].id);
 const page=doc.pages.find(p=>p.id===pageId)?pageId:doc.pages[0].id;
 const fonts=useCanvasFonts(doc);
 // What is selected: layers or groups on this page (several at once with Shift, Ctrl/Cmd+A or the Layers list).
 const [picked,setPicked]=React.useState<string[]>([]);
 const selection=React.useMemo(()=>picked.filter(id=>doc.layers[id]?.pageId===page),[picked,doc,page]);
 const selectedSet=React.useMemo(()=>new Set(selection),[selection]);
 // The text layer being typed in on the canvas, and its typing session (one undo step each).
 const [editing,setEditing]=React.useState<string|null>(null);
 const [session,setSession]=React.useState(0);
 const [savedDoc,setSavedDoc]=React.useState<{visual:Visual;doc:EditorDoc}|null>(null);
 const [busy,setBusy]=React.useState<''|'save'|'copy'|'download'|'restore'>('');
 const [restoring,setRestoring]=React.useState<string|null>(null);
 const [sharing,setSharing]=React.useState(false);
 const [versionsOpen,setVersionsOpen]=React.useState(false);
 const [keysOpen,setKeysOpen]=React.useState(false);
 const [tab,setTab]=React.useState<'design'|'layers'>('design');
 // Which panel sections this person keeps open, on this device (docs/right-panel-rules.md, rule 11).
 const who=useAccount()?.user?.email||'',panelMemory=who?'nmesis.panel.sections.'+personHash(who):'';
 const [hint,setHint]=React.useState(()=>mayEdit&&!hintSeen());
 const canvasBox=React.useRef<HTMLDivElement>(null),handle=React.useRef<StageHandle>({stage:null,ui:null,colourAt:()=>null,averageUnder:()=>null});
 // The soft lock: someone else editing opens it read only, with "Edit anyway".
 const presence=usePresence(visual.id,mayEdit);
 const readOnly=!mayEdit||!presence.checked||!presence.editing;
 const busyNote=editedBy(presence.others);
 const autosave=useAutosave(visual.id,{enabled:mayEdit&&presence.editing,doc,rev:history.rev,unsent:opened.unsent&&visual.id===opened.visual.id});
 // The box has its final size from the first paint (app/canvas.css: the picture's shape, fitted to the
 // space); the stage takes the box's measured width, so nothing moves when the canvas appears.
 const shownWidth=Math.floor(useSize(canvasBox).width);
 /** One change to the design (an immer recipe). `gesture` joins the open step of the same gesture: a drag, a slider, typing. */
 const change=React.useCallback((recipe:(d:import('immer').Draft<EditorDoc>)=>void,gesture?:string)=>{
  try{setHistory(h=>apply(h,recipe,gesture));return true}
  catch(e){toaster.toast({kind:'bad',message:e instanceof Error?e.message:'That change couldn’t be made.'});return false}
 },[toaster,setHistory]);
 const endGesture=React.useCallback(()=>setHistory(end),[setHistory]);
 const single=selection.length===1?doc.layers[selection[0]]:undefined;
 const layer=single&&single.kind!=='group'?single:null;
 const editingLayer=editing&&doc.layers[editing]?.kind==='text'?doc.layers[editing] as TextLayer:null;
 /** Picks layers: one alone, or adds and removes one (Shift, Ctrl/Cmd), or adds one (Shift with an arrow in the Layers list). */
 const select=React.useCallback((id:string|null,mode:SelectMode='replace')=>{
  if(id===null){setPicked([]);return}
  setPicked(now=>{
   const here=now.filter(x=>live.current.present.layers[x]?.pageId===page);
   if(mode==='replace')return [id];
   if(mode==='add')return here.includes(id)?here:[...here,id];
   return here.includes(id)?here.filter(x=>x!==id):[...here,id];
  });
 },[page]);
 function startTyping(id:string){
  if(readOnly)return;
  setSession(n=>n+1);setPicked([id]);setEditing(id);
 }
 const typingKey=(id:string)=>`type:${id}:${session}`;
 const type=(text:string)=>{if(!editingLayer)return;const l=editingLayer;change(d=>edit.update(d,l.id,{text,height:fitTextHeight({...l,text},fonts.family(l.font,l.fontWeight,l.italic).family)}),typingKey(l.id))};
 function stopTyping(){
  const l=editingLayer;setEditing(null);
  // Text typed away to nothing is removed, in the same undo step as the typing.
  if(l&&!l.text.trim()){change(d=>edit.remove(d,l.id),typingKey(l.id));setPicked([])}
  endGesture();
  canvasBox.current?.focus({preventScroll:true});
 }
 function pickPage(id:string){setPageId(id);setPicked([]);setEditing(null)}

 // A photo or an icon dragged over the canvas from its panel (the canvas shows where it will land).
 const [dropping,setDropping]=React.useState(false);
 // The eyedropper where the browser has none (Safari, Firefox): the next click on the canvas gives its colour. Esc cancels.
 const [picking,setPicking]=React.useState<((hex:string|null)=>void)|null>(null);
 const pickFromCanvas=React.useCallback(()=>new Promise<string|null>(resolve=>{setPicking(()=>(hex:string|null)=>{setPicking(null);resolve(hex)})}),[]);
 React.useEffect(()=>{if(!picking)return;const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();picking(null)}};window.addEventListener('keydown',esc,true);return()=>window.removeEventListener('keydown',esc,true)},[picking]);
 /** The colours behind a text, for the contrast hint: its own Background effect, else the page's colour (each stop of a gradient), else the picture under it. */
 const behind=React.useCallback((l:TextLayer):string[]=>{
  if(l.effect?.kind==='background')return [l.effect.colour];
  const bg=live.current.present.pages.find(p=>p.id===l.pageId)?.background;
  if(bg?.kind==='colour')return bg.gradient?sortedStops(bg.gradient).map(s=>s.colour):[bg.colour];
  const c=handle.current.averageUnder({x:l.x,y:l.y,width:l.width,height:l.height});
  return c?[c]:[];
 },[]);

 // The shell's panels add here while the editor is open.
 const add=React.useCallback(async(what:CanvasAdd)=>{
  if(readOnly){toaster.toast({kind:'info',message:busyNote?`${busyNote}. Press Edit anyway to change it.`:'You can view this design, not change it.'});return}
  let item=what;
  if(item.kind==='image'&&!(item.naturalWidth&&item.naturalHeight)){
   try{const img=await loadImage(item.src);item={...item,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight}}
   catch(e){toaster.toast({kind:'bad',message:e instanceof Error?e.message:'That picture could not be added.'});return}
  }
  const id=uuid();
  if(change(d=>edit.add(d,page,item,id)))setPicked([id]);
  // On a tablet the panel is a sheet over the canvas: close it so the new layer can be placed.
  if(window.matchMedia('(max-width: 768px)').matches)closePanel();
  canvasBox.current?.focus({preventScroll:true});
 },[change,toaster,page,readOnly,busyNote]);
 React.useEffect(()=>{const sink=(a:CanvasAdd)=>{void add(a)};setCanvasSink(sink);return()=>setCanvasSink(null)},[add]);

 // Closing with a change the page can't take with it (offline, refused, too large): the browser asks first. A change
 // that can go with the page needs no question: it is sent as the page closes (components/canvas/use-autosave.ts).
 React.useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(!autosave.atRisk())return;e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[autosave]);
 // Opened from this device's copy, which the Studio didn't have yet (the page closed before it arrived, or the
 // connection was lost): said once, and autosave sends it now.
 const restored=React.useRef(false);
 React.useEffect(()=>{if(!opened.unsent||restored.current)return;restored.current=true;toaster.toast({kind:'info',message:'Restored your unsaved changes.'})},[opened.unsent,toaster]);

 // ── What the selection can do (the panel, the keys and the Layers list share these) ──
 /** Ctrl/Cmd+D, Duplicate: copies next to the originals, selected. One undo step. */
 function duplicateSelected(){
  if(!selection.length||readOnly)return;const copies:string[]=[];
  const ok=change(d=>{for(const root of selection){const copy=uuid();edit.duplicate(d,root,x=>x===root?copy:uuid(),duplicateOffset(doc));copies.push(copy)}});
  if(ok)setPicked(copies);
 }
 /** Alt held as a drag starts: a copy where the layer is, in the drag's own undo step (the drop moves the copy). */
 const altDrag=React.useCallback((id:string,gesture:string)=>{
  if(readOnly)return null;const copy=uuid();
  if(!change(d=>{edit.duplicate(d,id,x=>x===id?copy:uuid(),{x:0,y:0})},gesture))return null;
  setPicked([copy]);return copy;
 },[readOnly,change]);
 function removeSelected(){
  if(!selection.length||readOnly)return;const n=selection.length;
  if(change(d=>{for(const id of selection)edit.remove(d,id)})){setPicked([]);if(n>1)toaster.toast({kind:'ok',message:`${n} layers deleted.`,action:{label:'Undo',run:()=>setHistory(undo)}})}
 }
 /** The header's Lock and Hide: every selected layer at once, one undo step. */
 function flagSelected(flag:'hidden'|'locked',on:boolean){
  if(!selection.length||readOnly)return;
  change(d=>{for(const id of selection)edit.setFlags(d,id,flag==='hidden'?{hidden:on}:{locked:on})});
 }
 function order(to:'forward'|'backward'|'front'|'back'){
  if(!selection.length||readOnly)return;
  // Several at once keep their order among themselves: whichever would pass another moves first.
  const asc=[...selection].sort((a,b)=>(doc.layers[a]?.index??0)-(doc.layers[b]?.index??0)),seq=to==='front'||to==='backward'?asc:[...asc].reverse();
  change(d=>{for(const id of seq)edit.reorder(d,id,to)});
 }
 function group(){
  if(readOnly)return;
  if(selection.length<2){toaster.toast({kind:'info',message:'Choose two or more layers to group: Shift-click them, or Shift with the arrows in Layers.'});return}
  const id=uuid();if(change(d=>edit.group(d,selection,id)))setPicked([id]);
 }
 function ungroup(){
  const groups=selection.filter(id=>doc.layers[id]?.kind==='group');if(!groups.length||readOnly)return;
  let out:string[]=[];
  if(change(d=>{out=groups.flatMap(g=>edit.ungroup(d,g))}))setPicked(out);
 }
 function align(how:Align){
  if(!selection.length||readOnly)return;
  // One layer or one group lines up with the page; several line up with each other.
  const alone=selection.length===1;
  const to=alone?{x:0,y:0,width:doc.width,height:doc.height,rotation:0}:boundsOf(doc,selection);
  if(to)change(d=>edit.align(d,selection,how,to));
 }
 function distribute(axis:'x'|'y'){if(selection.length>=3&&!readOnly)change(d=>edit.distribute(d,selection,axis))}
 function selectAll(){setPicked(siblings(doc,page,null).filter(l=>!hiddenIn(doc,l.id)).map(l=>l.id))}

 function onKey(e:React.KeyboardEvent){
  const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
  if(mod&&k==='z'&&!e.shiftKey){e.preventDefault();setHistory(undo);return}
  if(mod&&(k==='y'||(k==='z'&&e.shiftKey))){e.preventDefault();setHistory(redo);return}
  if(e.key==='?'){e.preventDefault();setKeysOpen(true);return}
  if(mod&&k==='a'){e.preventDefault();selectAll();return}
  if(e.key==='Escape'){setPicked([]);return}
  if(readOnly)return;
  if(!mod&&!e.altKey&&k==='t'){e.preventDefault();void add({kind:'text',style:'heading'});return}
  if(mod&&k==='g'){e.preventDefault();if(e.shiftKey)ungroup();else group();return}
  if(!selection.length)return;
  if(e.key==='Enter'&&layer?.kind==='text'){e.preventDefault();startTyping(layer.id);return}
  if(mod&&k==='d'){e.preventDefault();duplicateSelected();return}
  if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();removeSelected();return}
  // Ctrl/Cmd+] and [ move one step; with Shift, to the front or the back.
  if(mod&&(e.code==='BracketRight'||e.code==='BracketLeft'||e.key===']'||e.key==='['||e.key==='}'||e.key==='{')){
   e.preventDefault();const up=e.code==='BracketRight'||e.key===']'||e.key==='}';
   order(up?(e.shiftKey?'front':'forward'):(e.shiftKey?'back':'backward'));return;
  }
  const arrows:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  // Arrow keys: 1 px of the picture; Shift: 10 px. Locked layers stay where they are.
  const a=arrows[e.key];if(a){e.preventDefault();const by=e.shiftKey?10:1;change(d=>{for(const id of selection)if(!lockedIn(doc,id))edit.nudge(d,id,a[0]*by,a[1]*by)})}
 }

 // ── Pages ──
 function addPage(){const id=uuid();change(d=>edit.addPage(d,id,page));pickPage(id)}
 function duplicatePage(){const id=uuid();change(d=>edit.duplicatePage(d,page,id,uuid));pickPage(id);toaster.toast({kind:'ok',message:`Page ${pageIndex(doc,page)+2} is a copy of page ${pageIndex(doc,page)+1}.`})}
 function movePage(by:-1|1){const at=pageIndex(doc,page);change(d=>edit.movePage(d,page,at+by))}
 function removePage(){
  const at=pageIndex(doc,page),next=doc.pages[at+1]?.id||doc.pages[at-1]?.id;if(!next)return;
  change(d=>edit.removePage(d,page));pickPage(next);
  toaster.toast({kind:'ok',message:`Page ${at+1} deleted.`,action:{label:'Undo',run:()=>{setHistory(undo);setPageId(page)}}});
 }

 // ── Export ──
 /** Draws a page on the stage (switching to it) once its pictures and fonts are in. */
 async function showPage(id:string){
  if(id!==page){setPageId(id);setPicked([]);await nextPaint()}
  const p=doc.pages.find(x=>x.id===id);
  const keys=[...(p?.background.kind==='picture'?[p.background.asset]:[]),...drawOrder(doc,id).flatMap(l=>l.kind==='image'?[l.asset]:[])];
  await Promise.all(keys.map(k=>loadImage(assetSrc(k)).catch(()=>null)));
  await nextPaint();
 }
 /** One page at the picture's own size, without the handles or guides. */
 async function exportBlob(type:'image/png'|'image/jpeg',id:string):Promise<Blob>{
  if(!shownWidth)throw new Error('The canvas isn’t ready yet.');
  await showPage(id);
  // Every font in the design is loaded (or has fallen back, and the notice says so) before anything is drawn.
  const {file,failed}=await exportWithFonts(doc,{load:loadCanvasFont,ready:fonts.whenReady,draw:async()=>{
   const {stage,ui}=handle.current;if(!stage)throw new Error('The canvas isn’t ready yet.');
   const ratio=exportPixelRatio(doc,shownWidth),scale=shownWidth/doc.width;
   ui?.hide();
   try{
    const blob=await stage.toBlob({x:0,y:0,width:doc.width*scale,height:doc.height*scale,pixelRatio:ratio,mimeType:type,quality:0.92}) as Blob|null;
    if(!blob)throw new Error('The design could not be exported. Try again.');
    return blob;
   }finally{ui?.show()}
  }});
  // Made with the fallback for a missing font: said, never silent.
  const note=exportFallbackNotice(failed);if(note)toaster.toast({kind:'info',message:note});
  return file;
 }
 /** Save (a new version of the picture opened) or Duplicate design (a separate copy). Page 1 is the picture; every page is kept. */
 async function post(copy:boolean):Promise<Visual>{
  const back=page,blob=await exportBlob('image/png',doc.pages[0].id),form=new FormData();
  if(back!==doc.pages[0].id)setPageId(back);
  form.set('parentId',visual.id);form.set('doc',JSON.stringify(doc));if(copy)form.set('copy','1');
  form.set('image',new File([blob],editFileName(visual.title,'png',copy),{type:'image/png'}));
  const r=await studioFetch(EDITS_PATH,{method:'POST',body:form,signal:AbortSignal.timeout(90_000)});const d=await r.json().catch(()=>({})) as {visual?:Visual;error?:string};
  if(!r.ok||!d.visual)throw new Error(d.error||(copy?'The copy couldn’t be made. Try again.':'Your design could not be saved. Try again.'));
  return d.visual;
 }
 async function save(){
  if(busy)return;setBusy('save');
  try{
   const v=await post(false);setSavedDoc({visual:v,doc});
   toaster.toast({kind:'ok',message:'Saved as a new version. The original is unchanged.',action:{label:'Open in Projects',run:()=>router.push(viewerHref({kind:'visual',id:v.id}))}});
  }catch(e){toaster.toast({kind:'bad',message:e instanceof Error?e.message:'Your design could not be saved. Try again.'})}
  finally{setBusy('')}
 }
 /** "Duplicate design": "Copy of <name>" in the same folder, and the editor carries on with the copy, here. */
 async function duplicateDesign(){
  if(busy||readOnly)return;setBusy('copy');
  try{
   // The original keeps everything done so far (its draft), then the copy starts from the same design.
   await autosave.flush();
   const copy=await post(true),original=target.original||visual;
   const there=editorHref('visual',copy.id);if(there)window.history.replaceState(window.history.state,'',there);
   setTarget({visual:copy,original});setSavedDoc({visual:copy,doc});
   onSwitched(copy.id,opened);
  }catch(e){toaster.toast({kind:'bad',message:e instanceof Error?e.message:'The copy couldn’t be made. Try again.'})}
  finally{setBusy('')}
 }
 async function download(type:'png'|'jpg'|'zip'){
  if(busy)return;setBusy('download');const back=page;
  try{
   let blob:Blob,name:string;
   if(type==='zip'){
    const files=[];
    for(const [i,p] of doc.pages.entries())files.push({name:editFileName(visual.title,'png',false).replace(/\.png$/,`-page-${i+1}.png`),bytes:new Uint8Array(await (await exportBlob('image/png',p.id)).arrayBuffer())});
    blob=new Blob([zipStored(files) as BlobPart],{type:'application/zip'});name=editFileName(visual.title,'png',false).replace(/\.png$/,'-pages.zip');
   }else{blob=await exportBlob(type==='png'?'image/png':'image/jpeg',back);name=editFileName(visual.title,type,false)}
   const url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download=name;a.hidden=true;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60_000);
   toaster.toast({kind:'ok',message:type==='zip'?`Downloaded ${doc.pages.length} pages at full size, ${doc.width} × ${doc.height}.`:`Downloaded page ${pageIndex(doc,back)+1} at full size, ${doc.width} × ${doc.height}.`});
  }catch(e){toaster.toast({kind:'bad',message:e instanceof Error?e.message:'The download didn’t start. Try again.'})}
  finally{if(back!==page)setPageId(back);setBusy('')}
 }
 /** Restore: a new version made from that one; on the canvas as one change (undo takes it back). */
 async function restore(v:Version){
  if(busy||readOnly)return;setBusy('restore');setRestoring(v.id);
  try{
   const r=await studioFetch(`/api/edits/${v.id}/restore`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({parentId:visual.id}),signal:AbortSignal.timeout(60_000)});
   const d=await r.json().catch(()=>({})) as {visual?:Visual;design?:unknown;error?:string};
   const read=readDoc(d.design);
   if(!r.ok||!d.visual||!read.ok)throw new Error(d.error||'That version couldn’t be restored. Try again.');
   change(x=>edit.replace(x,read.doc));pickPage(read.doc.pages[0].id);setSavedDoc({visual:d.visual,doc:read.doc});setVersionsOpen(false);
   toaster.toast({kind:'ok',message:`Restored the version from ${dateTime(v.createdAt)} as a new version. Nothing was deleted.`,action:{label:'Undo',run:()=>setHistory(undo)}});
  }catch(e){toaster.toast({kind:'bad',message:e instanceof Error?e.message:'That version couldn’t be restored. Try again.'})}
  finally{setBusy('');setRestoring(null)}
 }

 const shareTarget=savedDoc?.visual||visual;
 const fontNote=fallbackNotice(fonts.failed);
 const dirty=doc!==(savedDoc?savedDoc.doc:start)||!!opened.draft;
 const mod=isMac()?'⌘':'Ctrl+';
 const drawn=drawOrder(doc,page),bg=doc.pages.find(p=>p.id===page)?.background;
 const viewOnly=!mayEdit?'View only':readOnly&&presence.checked?'View only':false;
 const picked1=selection.length===1?doc.layers[selection[0]]:null;
 const selectedWords=!selection.length?'':picked1?`, ${picked1.name} selected`:`, ${selection.length} layers selected`;
 const hasLayers=doc.pages.length>1||Object.keys(doc.layers).length>0;
 const baseLabel=bg?.kind==='colour'?'A plain colour':doc.base!==visual.id?'The original picture (kept as it is)':'Your picture (kept as it is)';
 const actions:PanelActions={change,endGesture,duplicate:duplicateSelected,remove:removeSelected,group,ungroup,order,align,distribute,typeOnCanvas:startTyping,
  flag:flagSelected,rename:(lid,name)=>change(d=>edit.rename(d,lid,name)),showLayers:()=>setTab('layers'),
  pickFromCanvas,fontMissing:fonts.missing,family:l=>fonts.family(l.font,l.fontWeight,l.italic).family,behind};
 const scaleNow=shownWidth>0?shownWidth/doc.width:0;
 const focusCanvas=()=>canvasBox.current?.focus({preventScroll:true});

 return <div className="canvas-editor">
  <div className="canvas-bar">
   <Link className="ds-btn icon sm quiet" href={viewerHref({kind:'visual',id:visual.id})} aria-label="Back to the picture" title="Back to the picture"><ArrowLeft aria-hidden="true"/></Link>
   <h1 className="canvas-title ds-truncate" title={visual.title}>{visual.title}</h1>
   <SaveStatus status={autosave.status} detail={autosave.detail} viewOnly={viewOnly} onRetry={autosave.retry}/>
   <span className="canvas-bar-group" role="group" aria-label="History">
    <IconButton label={`Undo (${mod}Z)`} size="sm" disabled={!canUndo(history)} onClick={()=>setHistory(undo)}><Undo2 aria-hidden="true"/></IconButton>
    <IconButton label={`Redo (${mod}Shift+Z)`} size="sm" disabled={!canRedo(history)} onClick={()=>setHistory(redo)}><Redo2 aria-hidden="true"/></IconButton>
   </span>
   <span className="canvas-bar-actions">
    {mayEdit&&maskEdit&&<Button size="sm" kind="quiet" icon={<Scissors aria-hidden="true"/>} disabled={!!busy||readOnly||hasLayers} title={hasLayers?'Mask edit changes the picture itself, so it works before layers are added':maskCost!==null?`Mask edit · ${creditWords(maskCost)}`:'Mask edit'} onClick={()=>setMaskOpen(true)}><span className="canvas-bar-word">Mask edit{maskCost!==null&&<span className="ds-btn-meta">· {creditWords(maskCost)}</span>}</span></Button>}
    {mayEdit&&<Button size="sm" kind="quiet" icon={<ClockArrowDown aria-hidden="true"/>} onClick={()=>setVersionsOpen(true)}>Versions</Button>}
    {mayEdit&&<Button size="sm" kind="quiet" icon={<Copy aria-hidden="true"/>} busy={busy==='copy'} disabled={(!!busy&&busy!=='copy')||readOnly} title="Duplicate design" onClick={()=>void duplicateDesign()}><span className="canvas-bar-word">Duplicate design</span></Button>}
    <Menu label="Download" size="sm" trigger={<Download aria-hidden="true"/>} text="Download">
     <MenuItem disabled={!!busy} onSelect={()=>void download('png')}>{doc.pages.length>1?`Page ${pageIndex(doc,page)+1}, PNG`:'PNG'}, {doc.width} × {doc.height}</MenuItem>
     <MenuItem disabled={!!busy} onSelect={()=>void download('jpg')}>{doc.pages.length>1?`Page ${pageIndex(doc,page)+1}, JPG`:'JPG'}, {doc.width} × {doc.height}</MenuItem>
     {doc.pages.length>1&&<><MenuSeparator/><MenuItem disabled={!!busy} onSelect={()=>void download('zip')}>All {doc.pages.length} pages, ZIP of PNGs</MenuItem></>}
    </Menu>
    <Button size="sm" icon={<Share2 aria-hidden="true"/>} onClick={()=>setSharing(true)}>Share</Button>
    {mayEdit&&<Button size="sm" kind="primary" icon={<Save aria-hidden="true"/>} busy={busy==='save'} disabled={(!!busy&&busy!=='save')||readOnly||!dirty} onClick={()=>void save()} title="Makes a new version of the picture from page 1, with every page kept. Nothing is overwritten.">{savedDoc&&!dirty?'Saved':'Save'}</Button>}
   </span>
  </div>
  <div className="canvas-body">
   <div className="canvas-area">
    {target.original&&<div className="ds-banner canvas-notice" role="status" data-copy-notice><Copy aria-hidden="true"/><span>You’re now editing the copy, “{visual.title}”.</span><Button size="sm" kind="quiet" onClick={()=>{void autosave.flush().finally(()=>onBack(target.original!.id))}}>Back to original</Button></div>}
    {mayEdit&&busyNote&&<div className="ds-banner warn canvas-notice" role="status" data-soft-lock><Users aria-hidden="true"/><span>{busyNote}.{readOnly?' It’s open read only for you.':' You’re both editing; each change is kept as its own draft.'}</span>{readOnly&&<Button size="sm" kind="quiet" onClick={presence.editAnyway}>Edit anyway</Button>}</div>}
    {opened.layersLost&&<div className="ds-banner warn canvas-notice" role="status"><Info aria-hidden="true"/><span>This picture’s layers didn’t load, so it opens as one flat picture. Saving still makes a new version.</span><Button size="sm" kind="quiet" onClick={onRetry}>Try again</Button></div>}
    {fontNote&&<div className="ds-banner warn canvas-notice" role="status" data-missing-fonts><Info aria-hidden="true"/><span>{fontNote}</span></div>}
    {picking&&<div className="ds-banner canvas-notice" role="status" data-picking><Pipette aria-hidden="true"/><span>Click anywhere on the canvas to take its colour. Esc cancels.</span><Button size="sm" kind="quiet" onClick={()=>picking(null)}>Cancel</Button></div>}
    {hint&&!readOnly&&<div className="ds-banner canvas-notice" role="note" data-editor-hint><Lightbulb aria-hidden="true"/><span>Click anything on the picture to change it on the right. Drag to move it, press T for text, and ? for every shortcut.</span><Button size="sm" kind="quiet" onClick={()=>{rememberHint();setHint(false);focusCanvas()}}>Got it</Button></div>}
    <div className="canvas-fit">
    <div ref={canvasBox} className="canvas-box" tabIndex={0} role="application" aria-roledescription="design canvas" data-editable={readOnly?undefined:'true'} data-undo-steps={history.past.length} data-selected-count={selection.length}
     aria-label={`Canvas, page ${pageIndex(doc,page)+1} of ${doc.pages.length}, ${drawn.length} ${drawn.length===1?'layer':'layers'}${selectedWords}`} aria-describedby="canvas-keys" onKeyDown={onKey} style={{['--canvas-ratio' as string]:String(doc.width/doc.height)} as React.CSSProperties}
     data-dropping={dropping?'true':undefined}
     // Which copy the design opened from: the Studio's, or this device's unsent one (then it says "Restored…").
     data-opened-from={opened.unsent?'device':'studio'}
     // A photo or an icon dragged from its panel lands where it is dropped (its middle on the pointer).
     onDragOver={e=>{if(!isCarrying())return;e.preventDefault();e.dataTransfer.dropEffect='copy';if(!dropping)setDropping(true)}}
     onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDropping(false)}}
     onDrop={e=>{setDropping(false);if(!isCarrying()||!(scaleNow>0))return;e.preventDefault();const r=e.currentTarget.getBoundingClientRect();dropCarried({x:(e.clientX-r.left)/scaleNow,y:(e.clientY-r.top)/scaleNow})}}>
     {shownWidth>0&&<CanvasStage doc={doc} pageId={page} shownWidth={shownWidth} selected={selection} reducedMotion={reduced} fonts={fonts} editing={editing} readOnly={readOnly} handle={handle}
      onSelect={(id,mode)=>select(id,mode)} onChange={(lid,patch,gesture)=>change(d=>edit.update(d,lid,patch),gesture)} onEditText={startTyping} onAltDrag={altDrag} onGestureEnd={endGesture}/>}
     {editingLayer&&shownWidth>0&&<TextEditor key={editingLayer.id+':'+session} layer={editingLayer} scale={shownWidth/doc.width} family={fonts.family(editingLayer.font,editingLayer.fontWeight,editingLayer.italic).family} onType={type} onDone={stopTyping}/>}
     {scaleNow>0&&drawn.filter(l=>l.kind==='text'&&fonts.missing(l.font)&&!hiddenIn(doc,l.id)).map(l=><span key={l.id} className="ds-badge warn canvas-missing-font" data-missing-font style={{left:l.x*scaleNow,top:l.y*scaleNow}} aria-hidden="true">Missing font</span>)}
     {picking&&<div className="canvas-pick" data-pick-overlay aria-hidden="true" onPointerDown={e=>{
      e.preventDefault();const r=e.currentTarget.getBoundingClientRect();
      picking(handle.current.colourAt((e.clientX-r.left)/scaleNow,(e.clientY-r.top)/scaleNow));
     }}/>}
    </div>
    <ToastSlot/>
    </div>
    <PageStrip doc={doc} current={page} readOnly={readOnly} onPick={pickPage} onAdd={addPage} onDuplicate={duplicatePage} onMove={movePage} onRemove={removePage}/>
    <p className="ds-help canvas-keys" id="canvas-keys"><span>Shift-click picks several; drag to move (hold {mod.replace('+','')} to stop snapping). {mod}D duplicates, {mod}G groups, {mod}Z undoes.</span><Button size="sm" kind="quiet" icon={<Keyboard aria-hidden="true"/>} onClick={()=>setKeysOpen(true)} title="All the keys (?)">Shortcuts</Button></p>
   </div>
   <PanelMemory storageKey={panelMemory}>
   <InspectorShell className="canvas-inspector" label="Design and layers" header={<>
    <div className="ds-inspector-headtabs"><InspectorTabs idBase="canvas-panel" label="Panel" value={tab} onChange={t=>setTab(t as 'design'|'layers')} tabs={[{id:'design',label:'Design'},{id:'layers',label:'Layers'}]}/></div>
    <SelectionHeader doc={doc} page={page} ids={selection} readOnly={readOnly} mod={mod} actions={actions}/>
   </>}>
    <InspectorTabPanel idBase="canvas-panel" tab={tab}>
     {tab==='design'
      ?<DesignPanel doc={doc} page={page} ids={selection} readOnly={readOnly} mod={mod} actions={actions} baseTitle={visual.title}/>
      :<LayersPanel doc={doc} page={page} selected={selectedSet} readOnly={readOnly} mod={mod} baseLabel={baseLabel}
        onSelect={(id,mode)=>select(id,mode)}
        onFlag={(id,flag,on)=>change(d=>edit.setFlags(d,id,flag==='hidden'?{hidden:on}:{locked:on}))}
        onRename={(id,name)=>change(d=>edit.rename(d,id,name))}
        onStep={(id,dir)=>change(d=>edit.reorder(d,id,dir==='front'?'forward':'backward'))}
        onPlace={(id,index)=>change(d=>edit.place(d,id,index))}
        onDelete={removeSelected} fontMissing={fonts.missing}/>}
    </InspectorTabPanel>
   </InspectorShell>
   </PanelMemory>
  </div>
  <ShortcutsDialog open={keysOpen} mod={mod} onClose={()=>{setKeysOpen(false);focusCanvas()}}/>
  <SharePanel open={sharing} onClose={()=>setSharing(false)} item={{kind:'visual',id:shareTarget.id,title:shareTarget.title,src:shareTarget.src,mine:shareTarget.mine!==false}}/>
  {maskOpen&&<Dialog open wide title="Mask edit" onClose={()=>{if(!maskBusy)setMaskOpen(false)}}>
   <AreaEditor key={visual.id} visual={visual} titled={false} onBusy={setMaskBusy} onSaved={v=>{setMaskOpen(false);const there=editorHref('visual',v.id);if(there)router.replace(there)}}/>
  </Dialog>}
  {mayEdit&&<VersionHistory open={versionsOpen} pictureId={visual.id} onClose={()=>setVersionsOpen(false)} onRestore={v=>void restore(v)} busy={restoring}/>}
 </div>;
}
