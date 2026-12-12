"use client";
import {LiveFrame} from '@/components/editor/live-frame';
import {useState,useRef,useEffect,useCallback} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {Camera,Columns2,Download,Film,FileJson,FolderSync,ImagePlus,Info,KeyRound,LogIn,Maximize2,MoreHorizontal,PenLine,RefreshCw,RotateCw,Scissors,Share2,Sparkles,Trash2,Wand2,X,ZoomIn,ChartNoAxesColumn} from 'lucide-react';
import {useBackoffPoll} from '@/lib/use-backoff-poll';
import {studioFetch} from '@/lib/studio-fetch';
import {importPinterestReference} from '@/lib/pinterest-client';
import {AccountNotices,UpsellChip,hasFeature,useAccount} from '@/components/studio-account';
import {visualQualityLabel,visualToolLabel} from '@/lib/visual-labels';
import {plainProviderText} from '@/lib/provider-words';
import {clipboardImage,validateClipboardImage} from '@/lib/clipboard-image';
import {GEMINI_IMAGE_MODELS,OPENAI_IMAGE_MODEL,refinementReferenceLimit,type ImageProvider} from '@/lib/image-models';
import {VisualComparison,compareOptions,type CompareWith} from '@/components/visual-comparison';
import {ImageDownload} from '@/components/image-download';
import {ConnectionSettings,type ConnectionStatus} from '@/components/connection-settings';
import {CONFIGURATORS,generationCount,type Configurator} from '@/lib/configurators';
import {RefinementReferences,type RefinementReference} from '@/components/refinement-references';
import {AreaEditor} from '@/components/area-editor';
import {submitSmartImage} from '@/lib/smart-reference-client';
import {SmartReviewView} from '@/components/smart-reference';
import {addReference,clearPicked,removeReference,updateReference,useReferenceTray,type TrayItem} from '@/lib/reference-tray';
import {toolOpen} from '@/lib/tools';
import {SharePanel} from '@/components/share/share-panel';
import {UpscalePanel} from '@/components/upscale-panel';
import {costLabel,refreshCredits,useCredits} from '@/components/credits';
import {googleImageCost,openaiImageCost,topazCost} from '@/lib/credits/words';
import {credits as creditWords,upsellWords} from '@/lib/ds/words';
import {useConfiguratorPresets,isDemoConfigurator,mergePresets} from '@/lib/configurator-presets';
import {NOT_CONNECTED} from '@/lib/frame-words';
import {VIEWS,localDirections,safePinterest,type View,type Direction,type Visual,type Asset} from '@/lib/studio';
import type {TopazJob} from '@/lib/topaz';
import {uploadReference} from '@/lib/reference-upload';
import {Button,IconButton,buttonClass} from '@/components/ds/button';
import {Banner} from '@/components/ds/shell';
import {State} from '@/components/ds/feedback';
import {Dialog} from '@/components/ds/dialog';
import {Field,Select,Textarea} from '@/components/ds/field';
import {Menu,MenuItem,MenuSeparator} from '@/components/ds/menu';
import {Viewer,type MediaItem} from '@/components/ds/media';
import {useToast,type ToastKind} from '@/components/ds/toast';
import {editorHref} from '@/components/canvas/open-in-editor';
import {WorkspaceFrame} from '@/components/workspace/frame';
import {EDITOR_TOOLS,EditorScreen,type GenerateBlocker} from '@/components/editor/editor-screen';
import {ConfiguratorStage,CostBadge,SaveToProject,type Version} from '@/components/editor/parts';
import {iframeConfigurator,restoreFrames} from '@/components/editor/iframe-configurator';
import type {ConfiguratorAdapter} from '@/components/editor/configurator';
import {useProject} from '@/components/editor/use-project';
import {imageCostKey,priceOf,upscalePrices} from '@/components/editor/visuals-engine';
import {KeyVisualReference} from '@/components/editor/kv-reference';
import {OutputQuality,TIERS,TIER_EDGE,TIER_SIZE,tierOfSize,type Tier} from '@/components/editor/kv-quality';
import {GenerationProgress,type ProgressPhase} from '@/components/editor/kv-progress';
import {VersionStrip} from '@/components/editor/version-strip';
import './editor-visuals.css';

// Key visual in the one editor (owner's pass, 2026-12-12). The canvas shows the car (the live configurator,
// through the adapter) or the result, with the result's own actions right under the picture and the
// versions under them once there are two. The panel holds only what the person decides: one reference
// (drop, browse, paste anywhere, or a link to any image or page) and the quality (1K to 8K, each with its
// credits). Everything else is fixed and never shown: the image engine (OpenAI), matching the reference
// faithfully, and the written brief. Generate takes the configurator's current view itself.

const DEFAULT_BRIEF='Create a premium automotive key visual using the Pinterest image for art direction, environment, lighting and atmosphere. Preserve the exact vehicle, angle, paint and trim from the configurator. Integrate the car naturally with matching perspective, grounded contact shadows and believable reflections. Remove all configurator controls and interface elements.';
// Fixed for this screen (owner items 7–9): one engine, reference matching always on.
const PROVIDER='openai' as const,MODEL=OPENAI_IMAGE_MODEL,REFERENCE_MODE='match-inspiration' as const;
// The 8K step (app/api/topaz/jobs): checked every few seconds, never for longer than this.
const ENLARGE_CHECK_MS=6000,ENLARGE_LIMIT_MS=15*60_000;
type Status=ConnectionStatus;
type Stage='car'|'result';
type ModelContext={registerTool?:(tool:unknown,options:{signal:AbortSignal})=>unknown};
type Progress={phase:ProgressPhase;startedAt:number;fromView:boolean;eightK:boolean;ids:string[]};
async function responseJson(r:Response):Promise<any>{const d:any=await r.json().catch(()=>({error:'The connection was interrupted. Your draft is preserved.'}));if(!r.ok)throw new Error(d.error||'Request failed.');return d}
// How the car view starts for a car: its explicit template setting (studio.car_settings).
const startView=(c:Configurator):View=>c.template==='choose-view'?VIEWS[0]:{id:'empty',src:'',title:'Your chosen view',finish:'Colour and trim from the configurator'};
function downloadJson(data:unknown,name:string){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
const when=(iso:string)=>{const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';return d.toDateString()===new Date().toDateString()?d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})};
const higgsDraft=(r:Visual)=>['draft','quoted'].includes(r.jobStatus||''),higgsUnknown=(r:Visual)=>['unknown','submitting'].includes(r.jobStatus||''),higgsRunning=(r:Visual)=>['queued','in_progress','archiving'].includes(r.jobStatus||'');
const wait=(ms:number,signal:AbortSignal)=>new Promise<void>((resolve,reject)=>{const t=setTimeout(resolve,ms);signal.addEventListener('abort',()=>{clearTimeout(t);reject(new DOMException('Stopped.','AbortError'))},{once:true})});
// A paste that belongs to a field (typing a link, a refinement) is the field's own.
const editable=(t:EventTarget|null)=>t instanceof HTMLElement&&(t.isContentEditable||!!t.closest('input,textarea,select,[contenteditable="true"]'));

export default function Studio(){
 const router=useRouter();const toaster=useToast();const say=useCallback((message:string,kind:ToastKind='info')=>toaster.toast({message,kind}),[toaster]);
 const project=useProject();
 const account=useAccount();const can=(key:Parameters<typeof hasFeature>[1])=>hasFeature(account,key);
 const [configurators,setConfigurators]=useState<Configurator[]>(CONFIGURATORS);const [configurator,setConfigurator]=useState<Configurator>(CONFIGURATORS[0]);// Home sends ?car=<name> ("Start from your cars") and ?brief=<words> ("What do you want to make?").
 useConfiguratorPresets(list=>{const asked=new URLSearchParams(location.search),wanted=asked.get('car'),first=(wanted&&list.find(c=>c.name===wanted))||list[0],words=asked.get('brief');if(words)setBrief(words.slice(0,600));setConfigurators(mergePresets(list));setConfigurator(c=>isDemoConfigurator(c)||wanted?first:c);setView(v=>v.id===VIEWS[0].id||wanted?startView(first):v)});const visualCount=1;
 const tray=useReferenceTray();const reference:TrayItem|null=tray[0]||null;
 const savedViews=useRef<Record<string,View[]>>({});const [view,setView]=useState<View>(VIEWS[0]);const [mode,setMode]=useState('live');const [brief,setBrief]=useState(DEFAULT_BRIEF);
 const [connectionOpen,setConnectionOpen]=useState(false);const [status,setStatus]=useState<Status|null>(null);const [error,setError]=useState('');
 // The reference: an upload in progress, a link being read, and the link's own words.
 const [moodUpload,setMoodUpload]=useState('');const [moodUploadError,setMoodUploadError]=useState('');const moodAbort=useRef<AbortController|null>(null);const pinVersion=useRef(0);
 const [link,setLink]=useState('');const [linking,setLinking]=useState(false);const [linkError,setLinkError]=useState('');const linkAbort=useRef<AbortController|null>(null);const pinOf=useRef(new Map<string,string>());
 useEffect(()=>()=>{pinVersion.current++;moodAbort.current?.abort();linkAbort.current?.abort()},[]);
 useEffect(()=>{if(!moodUpload)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[moodUpload]);
 // One reference, chosen by the person: nothing picked automatically stays, and a longer tray keeps its first.
 useEffect(()=>{clearPicked();const now=tray.filter(t=>!t.picked);if(now.length>1)addReference(now[0],{replace:true})/* eslint-disable-line react-hooks/exhaustive-deps -- once, on opening */},[]);
 const [directions,setDirections]=useState<Direction[]>(localDirections(DEFAULT_BRIEF,VIEWS[0].title));const [direction,setDirection]=useState(0);
 // Kept for the area editor's saved version (its own line); this screen always generates with OpenAI.
 const [,setProvider]=useState<ImageProvider>(PROVIDER);const [,setImageModel]=useState<string>(MODEL);
 const creditInfo=useCredits();const [cleaningEmpty,setCleaningEmpty]=useState(false);const [tier,setTier]=useState<Tier>('2k');const size=TIER_SIZE[tier];const [results,setResults]=useState<Visual[]>([]);const [busy,setBusy]=useState(false);const [historyError,setHistoryError]=useState('');const [historyLoading,setHistoryLoading]=useState(false);const [historyLoaded,setHistoryLoaded]=useState(false);
 const [trashOpen,setTrashOpen]=useState(false),[deletedVisuals,setDeletedVisuals]=useState<Visual[]>([]),[trashLoading,setTrashLoading]=useState(false),[trashError,setTrashError]=useState(''),[managingVisual,setManagingVisual]=useState('');
 // The editor: what the canvas shows, the version in it, and the result's own dialogs.
 const [stage,setStage]=useState<Stage>('car');const [currentId,setCurrentId]=useState<string|null>(null);const [refineOpen,setRefineOpen]=useState(false);const [compareOpen,setCompareOpen]=useState<false|CompareWith>(false);
 const [creatingFilm,setCreatingFilm]=useState(false);const [shareOpen,setShareOpen]=useState(false);const [refinement,setRefinement]=useState('');const [refinementImages,setRefinementImages]=useState<RefinementReference[]>([]);const [readingReferences,setReadingReferences]=useState(false);const refinementOwner=useRef('');const imagePollIndex=useRef(0);const [upscaleOpen,setUpscaleOpen]=useState(false);const [areaOpen,setAreaOpen]=useState(false);const [areaBusy,setAreaBusy]=useState(false);
 // Generation progress: the real step, when it started, and the picture's load (the last step).
 const [progress,setProgress]=useState<Progress|null>(null);const [loadedSrc,setLoadedSrc]=useState('');const enlarging=useRef<AbortController|null>(null);
 useEffect(()=>()=>enlarging.current?.abort(),[]);
 // Full screen: the reference or the result (components/ds/media.tsx Viewer: Escape closes, focus returns).
 const [viewing,setViewing]=useState<{items:MediaItem[];index:number;edit:boolean}|null>(null);
 const iframeRef=useRef<HTMLIFrameElement>(null);const assets=useRef(new Map<string,Asset>());const originals=useRef(new Map<string,string>());const pendingAssets=useRef(new Map<string,Promise<Asset>>());const working=useRef(false);
 const current=useRef({view,brief,results,configurator,visualCount});current.current={view,brief,results,configurator,visualCount};
 const captureVersion=useRef(0);
 // The configurator is reached only through the adapter (components/editor/configurator.ts).
 const adapter=useRef<ConfiguratorAdapter|null>(null);
 useEffect(()=>{const a=iframeConfigurator(()=>iframeRef.current,()=>current.current.configurator.url);adapter.current=a;return()=>{a.dispose();if(adapter.current===a)adapter.current=null}},[]);
 const [preparing,setPreparing]=useState(false);const preparingRef=useRef(false);
 // Only someone who may change work adds a reference or generates: a viewer, staff viewing a client or an ended plan looks only.
 const mayChange=!!account&&account.workspace.open&&account.role!=='viewer'&&!account.viewingAs;

 // A link to any image or page (app/api/pinterest): it becomes the reference, replacing the one before.
 async function addLink(value:string):Promise<TrayItem|null>{
  const url=value.trim();if(!url)return null;linkAbort.current?.abort();const controller=new AbortController();linkAbort.current=controller;
  setLinking(true);setLinkError('');
  try{
   const d=await importPinterestReference(url,AbortSignal.any([controller.signal,AbortSignal.timeout(90_000)]));
   const item:TrayItem={key:'link:'+d.id,src:d.url,thumb:d.url+'?thumb=1',name:d.name.slice(0,100)||'Your link',provider:d.pin?'pinterest':'upload',assetId:d.id};
   if(d.pin)pinOf.current.set(item.key,d.pin);
   addReference(item,{replace:true});setLink('');return item;
  }catch(e){if((e as Error).name!=='AbortError')setLinkError((e as Error).name==='TimeoutError'?'Reading the link took too long. Try again, or save the picture and drop it here.':(e as Error).message);return null}
  finally{if(linkAbort.current===controller){setLinking(false);linkAbort.current=null}}
 }
 async function autoGenerate(){
  if(preparingRef.current||working.current||moodUpload||moodUploadError||linking)return;
  if(!status?.generation){setConnectionOpen(true);return}if(!reference&&!link.trim()){setError('Add a reference first: a picture that shows the look you want.');return}
  preparingRef.current=true;setPreparing(true);setError('');const version=captureVersion.current;const eightK=tier==='8k';
  setProgress({phase:'view',startedAt:Date.now(),fromView:true,eightK,ids:[]});
  try{
   // 8K needs the enlargement step: check it can run before anything is spent.
   if(eightK){const t=await studioFetch('/api/topaz/connection',{signal:AbortSignal.timeout(20_000)}).then(responseJson).catch(()=>null);if(!t?.available)throw new Error('8K isn’t available right now, so nothing was made. Choose 4K, or ask Nmesis.')}
   // A link typed but not added yet is added first.
   const ref=link.trim()?await addLink(link):reference;if(!ref)throw new Error(link.trim()?'The link couldn’t be added. Check it, or drop the picture instead.':'Add a reference first: a picture that shows the look you want.');
   let chosen=view;
   // Live: the view already taken while the configurator still shows it (the same state) is used as it is:
   // no new frame is taken and nothing is counted. Any change takes the view again (owner, 2026-12-06).
   if(mode==='live'){const a=adapter.current;if(view.frame&&view.stateKey&&a?.sameState&&await a.sameState(view.stateKey))chosen=view;else{chosen=await takeFrame();setView(chosen)}}
   if(!chosen.src)throw new Error('Choose a car reference first.');
   const mood=await resolveReference(ref);
   if(version!==captureVersion.current)throw new Error('The vehicle changed. Choose its angle and generate again.');
   const made=await generate(undefined,{view:chosen,mood,pin:ref.provider==='pinterest'?pinOf.current.get(ref.key)||'':''});
   const first=made.find(v=>v.status==='ready');
   if(first&&eightK){await enlarge(first)}
   setProgress(p=>p&&first?{...p,phase:'finish'}:null);
  }catch(e){setError((e as Error).message);setProgress(null)}
  finally{preparingRef.current=false;setPreparing(false)}
 }
 // In live mode the configurator must be on screen to be captured: show it first.
 function startGenerate(){if(mode==='live'&&stage!=='car'){setStage('car');setAreaOpen(false);requestAnimationFrame(()=>requestAnimationFrame(()=>void autoGenerate()));return}void autoGenerate()}

 function chooseConfigurator(c:Configurator){captureVersion.current++;setConfigurator(c);setView(savedViews.current[c.id]?.[0]||startView(c));setMode('live');setStage('car');setError('');setDirections(localDirections(brief,'selected vehicle view'));setDirection(0)}
 const refreshStatus=useCallback(async()=>{try{const r=await studioFetch('/api/status');if(r.status===401){setStatus({generation:false,storage:false,signedOut:true});return}setStatus(await responseJson(r))}catch{setError('Studio connection is unavailable. Your draft is still here.')}},[]);
 const refreshResults=useCallback(async()=>{setHistoryLoading(true);try{const data=await responseJson(await studioFetch('/api/visuals'));setResults(data.visuals);setHistoryError(data.warning||'')}catch(e){setHistoryError((e as Error).message)}finally{setHistoryLoading(false);setHistoryLoaded(true)}},[]);
 useEffect(()=>{void refreshStatus()},[refreshStatus]);
 useBackoffPoll(async()=>{await refreshStatus();return 'same'},{base:10000,max:60000,enabled:!!status?.sponsorPending});
 const statusKnown=!!status;useEffect(()=>{if(status?.storage)void refreshResults();else if(statusKnown)setHistoryLoaded(true)},[status?.storage,statusKnown,refreshResults]);
 useEffect(()=>{const handler=(e:BeforeUnloadEvent)=>{if(working.current||preparingRef.current){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',handler);return()=>window.removeEventListener('beforeunload',handler)},[]);
 useEffect(()=>{
  const context=(document as Document&{modelContext?:ModelContext}).modelContext;if(!context?.registerTool)return;const lifecycle=new AbortController();
  const tools=[
   {name:'read_studio_brief',description:'Read the selected vehicle view, campaign brief, and saved visual statuses.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true},execute:async()=>({vehicle:current.current.configurator.name,configurator:current.current.configurator.url,visualCount:current.current.visualCount,hasProductReference:!!current.current.view.src,view:current.current.view.title,finish:current.current.view.finish,brief:current.current.brief,visuals:current.current.results.map(v=>({id:v.id,title:v.title,status:v.status}))})},
   {name:'stage_studio_brief',description:'Update the visible campaign brief and optionally choose a supplied capture. Does not generate or spend credits.',inputSchema:{type:'object',properties:{brief:{type:'string',minLength:8,maxLength:2000},viewId:{type:'string',enum:VIEWS.map(v=>v.id)}},required:['brief'],additionalProperties:false},annotations:{readOnlyHint:false},execute:async(input:{brief?:unknown;viewId?:unknown})=>{if(typeof input?.brief!=='string'||input.brief.trim().length<8||input.brief.length>2000)throw new Error('Brief must contain 8–2000 characters.');const viewId=typeof input.viewId==='string'?input.viewId:undefined;if(input.viewId!==undefined&&!VIEWS.some(v=>v.id===viewId))throw new Error('Unknown capture.');if(viewId&&current.current.configurator.id!=='s08')throw new Error('These supplied captures belong to a different preset vehicle; capture the currently selected vehicle instead.');const v=VIEWS.find(v=>v.id===viewId)||current.current.view;const text=input.brief;setBrief(text);setView(v);setMode('capture');setDirections(localDirections(text,v.title));setDirection(0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return{staged:true,view:v.title,brief:text,generationStarted:false}}}
  ];
  // A tool the browser refuses is simply not offered; the screen works without it.
  tools.forEach(tool=>Promise.resolve(context.registerTool?.(tool,{signal:lifecycle.signal})).catch(()=>undefined));return()=>lifecycle.abort();
 },[]);
 async function resolveReference(item:TrayItem):Promise<{src:string;name:string}>{
  if(item.assetId)return {src:'/api/assets/'+item.assetId,name:item.name};
  if(item.provider==='unsplash'){
   const d=await responseJson(await studioFetch('/api/references/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:item.provider,id:item.key.slice(item.provider.length+1)}),signal:AbortSignal.timeout(45_000)}));
   updateReference(item.key,{assetId:d.id});return {src:'/api/assets/'+d.id,name:item.name};
  }
  return {src:(await ensureAsset(item.src)).url,name:item.name};
 }
 async function ensureAsset(src:string):Promise<Asset>{
  const known=assets.current.get(src);if(known)return known;if(src.startsWith('/api/assets/'))return{id:src.split('?')[0].split('/').pop()!,url:src};
  const pending=pendingAssets.current.get(src);if(pending)return pending;
  const work=(async()=>{const blob=await (await studioFetch(src)).blob();const originalSrc=originals.current.get(src);const original=originalSrc?await(await studioFetch(originalSrc)).blob():blob;const data=await uploadReference(blob,original);assets.current.set(src,data);return data})();
  pendingAssets.current.set(src,work);try{return await work}finally{pendingAssets.current.delete(src)}
 }
 const selected=(currentId&&results.find(r=>r.id===currentId))||null;const shown=selected||results[0]||null;
 async function createLaunchFilm(){if(!shown||creatingFilm)return;setCreatingFilm(true);try{const source=await ensureAsset(shown.src);const d=await responseJson(await studioFetch('/api/films',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sourceId:source.id,title:shown.title,vehicle:shown.vehicle||configurator.name})}));router.push('/films?id='+d.film.id)}catch(e){say((e as Error).message,'bad')}finally{setCreatingFilm(false)}}
 // A picture dropped, browsed or pasted becomes the reference, replacing the one before.
 async function receiveMood(file?:File){
  if(!file)return;try{validateClipboardImage(file)}catch(e){setMoodUploadError((e as Error).message);return}
  moodAbort.current?.abort();const version=++pinVersion.current,controller=new AbortController();moodAbort.current=controller;
  setMoodUpload('Preparing image…');setMoodUploadError('');setError('');
  try{
   if(!status?.storage)throw new Error('Image storage is not connected yet. Wait a moment, then retry.');
   const asset=await uploadReference(file,file,{signal:controller.signal,upload:true,onStage:stage=>{if(version===pinVersion.current)setMoodUpload(stage)}});
   if(version!==pinVersion.current)return;
   addReference({key:'upload:'+asset.id,src:asset.url,thumb:asset.url+'?thumb=1',name:file.name.slice(0,100)||'Your upload',provider:'upload',assetId:asset.id},{replace:true});
   say('Reference added. Original saved.','ok');
  }catch(e){if(version===pinVersion.current&&(e as Error).name!=='AbortError')setMoodUploadError((e as Error).name==='TimeoutError'?'Upload took too long. Try again.':(e as Error).message)}
  finally{if(version===pinVersion.current)setMoodUpload('')}
 }
 // Generate takes the configurator's exact frame (app/api/frames/current), kept like an upload and saved as an angle.
 // When the configurator sends no view or isn't connected, it says so.
 async function takeFrame(){const a=adapter.current;if(!a)throw new Error(NOT_CONNECTED);const version=captureVersion.current;const shot=await a.capture();if(version!==captureVersion.current)throw new Error('The vehicle changed. Choose its angle and generate again.');
  const chosen:View={id:shot.id,src:shot.url,title:shot.view||'Your chosen angle',finish:shot.finish||'Exact colour and trim from the configurator',...shot.frame?{frame:shot.frame}:{},...shot.stateKey?{stateKey:shot.stateKey}:{}};savedViews.current[configurator.id]=[chosen,...(savedViews.current[configurator.id]||[]).filter(v=>v.id!==chosen.id)].slice(0,6);return chosen}
 // Makes the image (or a refinement of `parent`) and returns what was saved.
 async function generate(parent?:Visual,prepared?:{view:View;mood:{src:string;name:string};pin?:string}):Promise<Visual[]>{const productView=prepared?.view||view;const moodReference=prepared?.mood;if(working.current)return [];if(!parent&&!productView.src){setError('Add a picture of the car before generating.');return []}if(!status?.generation){setError('Connect your AI key to generate.');return []}if(!parent&&!moodReference){setError('Add a reference first: a picture that shows the look you want.');return []}if(parent&&!refinement.trim()){say('Describe what you would like to change.','bad');return []}if(parent&&(readingReferences||refinementImages.length>refinementReferenceLimit(PROVIDER,MODEL))){say('Wait for your references to load.','bad');return []}
 working.current=true;setBusy(true);setError('');const originalRefinement=refinement;const originalReferences=parent?[...refinementImages]:[];const count=generationCount(visualCount,!!parent);const made:Visual[]=[];
 // A refinement keeps its version's size; a new image takes the chosen quality (8K is made at 4K first).
 const outputSize=parent?TIER_SIZE[tierOfSize(parent.upscale?undefined:parent.size)]:size;
 if(parent)setProgress({phase:'generate',startedAt:Date.now(),fromView:false,eightK:false,ids:[]});
 try{
  // A configurator frame whose file has expired (regenerate, a variation, a saved angle) is taken again from its
  // reference first, through the frame route and the company's limits; it keeps its id.
  await restoreFrames(parent?parent.frames||[]:[productView.frame],studioFetch);
  const product=parent?.sourceId?{id:parent.sourceId}:await ensureAsset(productView.src);const inspiration=parent?.moodId?{id:parent.moodId}:await ensureAsset(moodReference!.src);
  const refinementReferenceIds:string[]=[];for(const reference of originalReferences)refinementReferenceIds.push((await ensureAsset(reference.src)).id);
  // Matching the reference is always on (owner item 8); the brief is the fixed default unless Home passed one.
  const generationBrief=parent?.brief||brief;
  const requests=Array.from({length:count},(_,i)=>({id:crypto.randomUUID(),title:parent?parent.title+' · refined':configurator.name+' · '+String(i+1).padStart(2,'0'),src:'',status:'pending' as const,createdAt:new Date().toISOString()}));
  // The new versions go to the front of the history; the first is shown while it is made.
  setResults(prev=>[...requests,...prev]);setCurrentId(requests[0].id);setStage('result');setAreaOpen(false);
  setProgress(p=>({...(p||{startedAt:Date.now(),fromView:false,eightK:false}),phase:'generate',ids:requests.map(r=>r.id)}));
  await Promise.all(requests.map(async(job,i)=>{try{const payload={...job,vehicle:parent?.vehicle||configurator.name,configurator:parent?.configurator||configurator.url,sourceId:product.id,moodId:inspiration.id,referenceMode:REFERENCE_MODE,brief:generationBrief,finish:parent?.finish||productView.finish,angle:parent?.angle||productView.title,scene:brief,variant:i,size:outputSize,provider:PROVIDER,generate:false,model:MODEL,pin:parent?.pin||safePinterest(prepared?.pin||'')||'',parentId:parent?.id,refinementReferenceIds:parent?refinementReferenceIds:undefined,refinement:parent?originalRefinement:undefined};const data=await submitSmartImage('/api/generate',payload);made.push(data.visual);setResults(prev=>prev.map(x=>x.id===job.id?data.visual:x))}catch(e){setResults(prev=>prev.map(x=>x.id===job.id?{...x,status:'failed',error:(e as Error).message}:x))}}));
  if(parent)setProgress(p=>p&&made.some(v=>v.status==='ready')?{...p,phase:'finish'}:null);
 }catch(e){setError((e as Error).message);setProgress(null)}finally{working.current=false;setBusy(false);refreshCredits()}
 return made}
 // 8K: the 4K image, enlarged by the Studio's upscale (app/api/topaz/jobs), checked every few seconds while
 // this page is open. The 4K image is saved either way; if the 8K step can't finish, it says so in words.
 async function enlarge(visual:Visual):Promise<Visual|null>{
  enlarging.current?.abort();const controller=new AbortController();enlarging.current=controller;const signal=controller.signal;
  setProgress(p=>p&&{...p,phase:'upscale',ids:[visual.id]});
  try{
   let job=(await responseJson(await studioFetch('/api/topaz/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),parentId:visual.id,edge:TIER_EDGE['8k']}),signal:AbortSignal.any([signal,AbortSignal.timeout(65_000)])}))).job as TopazJob;
   const until=Date.now()+ENLARGE_LIMIT_MS;
   while(['submitting','queued','processing','archiving'].includes(job.status)){
    if(Date.now()>until)throw new Error('It is taking longer than usual; it will appear under Upscale when it is ready.');
    await wait(ENLARGE_CHECK_MS,signal);
    job=(await responseJson(await studioFetch('/api/topaz/jobs/'+encodeURIComponent(job.id),{method:'POST',signal:AbortSignal.any([signal,AbortSignal.timeout(110_000)])}))).job as TopazJob;
   }
   if(job.status==='ready'&&job.visual){putImage(job.visual);setCurrentId(job.visual.id);return job.visual}
   throw new Error(job.error||'The enlargement could not finish.');
  }catch(e){if((e as Error).name!=='AbortError')setError('Your 4K image is saved. The 8K version didn’t finish: '+plainProviderText((e as Error).message)+' You can try again with Upscale.');return null}
  finally{if(enlarging.current===controller)enlarging.current=null;refreshCredits()}
 }
 function applyAsInspiration(visual:Visual){
  if(working.current||busy||areaBusy||preparing||readingReferences||managingVisual)return;
  const assetId=/^\/api\/assets\/([a-z0-9-]{8,80})/.exec(visual.src)?.[1];
  if(!assetId){say('This image can’t be used as a reference.','bad');return}
  addReference({key:'visual:'+visual.id,src:visual.src,name:visual.title||'Your visual',provider:'upload',assetId},{replace:true});
  setAreaOpen(false);setUpscaleOpen(false);setRefineOpen(false);setStage('car');setError('');
  say('This image is now your reference. Choose your car and generate when ready.','ok');
 }
 async function openDeleted(){setTrashOpen(true);setTrashLoading(true);setTrashError('');try{const d=await responseJson(await studioFetch('/api/visuals?deleted=1'));setDeletedVisuals(d.visuals);setTrashError(d.warning||'')}catch(e){setTrashError((e as Error).message)}finally{setTrashLoading(false)}}
 async function restoreDeleted(visual:Visual){if(working.current)return;working.current=true;setManagingVisual(visual.id);setTrashError('');try{await responseJson(await studioFetch('/api/visuals/'+visual.id,{method:'POST'}));setDeletedVisuals(prev=>prev.filter(v=>v.id!==visual.id));await refreshResults();say('Image restored.','ok')}catch(e){setTrashError((e as Error).message);say((e as Error).message,'bad')}finally{working.current=false;setManagingVisual('')}}
 async function removeVisual(visual:Visual){if(working.current||areaBusy||readingReferences||preparing||creatingFilm)return;working.current=true;setManagingVisual(visual.id);try{await responseJson(await studioFetch('/api/visuals/'+visual.id,{method:'DELETE'}));setResults(prev=>prev.filter(v=>v.id!==visual.id));if(currentId===visual.id){setCurrentId(null);setAreaOpen(false)}if(shown?.id===visual.id){setAreaOpen(false);setRefineOpen(false);setUpscaleOpen(false)}toaster.toast({message:'Moved to Deleted images.',kind:'ok',action:{label:'Undo',run:()=>void restoreDeleted(visual)}})}catch(e){say((e as Error).message,'bad')}finally{working.current=false;setManagingVisual('')}}
 async function cleanEmpty(){if(working.current)return;working.current=true;setCleaningEmpty(true);try{const d=await responseJson(await studioFetch('/api/visuals/cleanup',{method:'POST'}));await refreshResults();say(d.removed?d.removed+' empty entries removed. Finished images are preserved.':'No empty drafts to remove.','ok')}catch(e){setHistoryError((e as Error).message)}finally{working.current=false;setCleaningEmpty(false)}}
 function exportBrief(){downloadJson({vehicle:configurator.name,configurator:configurator.url,view:{title:view.title,finish:view.finish},brief,direction:directions[direction],quality:tier.toUpperCase(),output:size,referenceStatus:reference?'Reference selected':'No reference',notes:'The car capture defines product identity. The reference defines camera, lens, composition, light and mood.'},'nmesis-creative-brief.json')}

 const putImage=(visual:Visual)=>setResults(prev=>[visual,...prev.filter(x=>x.id!==visual.id)]);
 // Only the person who started a job checks on it, and only while they may change work: a viewer, staff viewing a client or an ended plan would be refused (check:ui).
 const imageWaiting=(v:Visual)=>v.provider==='higgsfield'&&higgsRunning(v)&&v.mine!==false&&mayChange;
 useBackoffPoll(async()=>{if(working.current)return 'same';const pending=results.filter(imageWaiting);if(!pending.length)return 'idle';const visual=pending[imagePollIndex.current++%pending.length];working.current=true;try{const d=await responseJson(await studioFetch(`/api/image-jobs/${visual.id}/refresh`,{method:'POST'}));putImage(d.visual);return d.visual.jobStatus!==visual.jobStatus?'changed':'same'}catch(e){setHistoryError((e as Error).message);return 'same'}finally{working.current=false}},{base:8000,max:48000,enabled:results.some(imageWaiting)});
 // Read saved status even after the original request/tab disconnects. Never resubmit.
 useEffect(()=>{
  const pending=results.filter(v=>v.status==='pending'&&v.provider!=='higgsfield');if(!pending.length)return;
  let canceled=false,checking=false,index=0;const controller=new AbortController();
  const check=async()=>{if(document.hidden||checking)return;checking=true;const visual=pending[index++%pending.length];
   try{const r=await studioFetch('/api/visuals/'+encodeURIComponent(visual.id),{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});if(!r.ok)return;const d=await r.json() as {visual?:Visual},updated=d.visual;if(!canceled&&updated?.id===visual.id&&['ready','failed'].includes(updated.status))setResults(prev=>prev.map(v=>v.id===visual.id&&v.status==='pending'?updated:v))}catch(e){if(!canceled&&(e as Error).name!=='AbortError')setHistoryError('Could not check this render yet. Refresh the gallery to check again.')} finally{checking=false}
  };
  const timer=setInterval(()=>void check(),15000);window.addEventListener('focus',check);
  return()=>{canceled=true;clearInterval(timer);controller.abort();window.removeEventListener('focus',check)};
 },[results]);
 // Paste anywhere on the screen (Ctrl or Cmd+V): a picture, or a link, becomes the reference. A field keeps its
 // own paste, and an open dialog (refine, share) is left alone; the phone's settings sheet is part of the screen.
 const lock=busy||preparing;
 const pasteState=useRef({lock,mayChange,receiveMood,addLink});pasteState.current={lock,mayChange,receiveMood,addLink};
 useEffect(()=>{
  const onPaste=(e:ClipboardEvent)=>{
   const s=pasteState.current;if(e.defaultPrevented||!s.mayChange||s.lock||!e.clipboardData)return;
   if(Array.from(document.querySelectorAll('dialog[open]')).some(d=>!d.classList.contains('ds-panel-sheet')))return;
   const file=clipboardImage(e.clipboardData);
   if(file){e.preventDefault();void s.receiveMood(file);return}
   if(editable(e.target))return;
   const text=e.clipboardData.getData('text').trim();if(/^https:\/\/\S+$/i.test(text)){e.preventDefault();void s.addLink(text)}
  };
  document.addEventListener('paste',onPaste);return()=>document.removeEventListener('paste',onPaste);
 },[]);

 // ── The editor ──────────────────────────────────────────────────────────
 function adoptVersion(r:Visual){if(refinementOwner.current!==r.id){setRefinement('');setRefinementImages([]);refinementOwner.current=r.id}}
 function pickVersion(id:string){
  if(areaBusy)return;const r=results.find(v=>v.id===id);if(!r)return;
  if(r.lineup){router.push('/lineup?visual='+r.id);return}
  setCurrentId(r.id);setStage('result');setUpscaleOpen(false);setAreaOpen(false);setCompareOpen(false);
  if(r.status==='ready')adoptVersion(r);
 }
 function openRefine(){if(!shown)return;if(refinementOwner.current!==shown.id)adoptVersion(shown);setAreaOpen(false);setRefineOpen(true)}
 const enlargingNow=progress?.phase==='upscale';
 const working8k=lock||enlargingNow;
 const tierCost=(t:Tier)=>{const image=priceOf(creditInfo,imageCostKey(PROVIDER,MODEL,TIER_SIZE[t]),PROVIDER);if(t!=='8k'||image===null)return image;const up=priceOf(creditInfo,topazCost(TIER_EDGE['8k']),'topaz');return up===null?null:image+up};
 const tierCosts=Object.fromEntries(TIERS.map(t=>[t,tierCost(t)])) as Record<Tier,number|null>;
 // A quality the plan doesn't include stays visible with a lock and why (rule 20).
 const maxEdge=account?.maxEdge??TIER_EDGE['8k'];
 const tierLocks:Partial<Record<Tier,string>>={};
 for(const t of TIERS)if(account&&TIER_EDGE[t]>Math.max(maxEdge,TIER_EDGE['2k']))tierLocks[t]='Not on your plan. Ask Nmesis for larger pictures.';
 if(account&&!can('studio.upscale'))tierLocks['8k']=upsellWords(account.upsell['studio.upscale']||'Enterprise');
 useEffect(()=>{if(tierLocks[tier])setTier('2k')/* eslint-disable-line react-hooks/exhaustive-deps -- a quality that is no longer on the plan falls back once */},[account]);
 const cost=tierCosts[tier];
 const billing=creditInfo?.billing[PROVIDER];
 const ready=shown?.status==='ready'&&!shown.example?shown:null;
 const areaProvider=ready?.provider==='google'?'google':'openai';
 const areaCost=priceOf(creditInfo,areaProvider==='google'?googleImageCost(ready?.model&&GEMINI_IMAGE_MODELS.some(m=>m.id===ready.model)?ready.model:GEMINI_IMAGE_MODELS[0].id,'2048x1152'):openaiImageCost('2048x1152'),areaProvider);
 const upscaleCosts=upscalePrices(creditInfo,account?.maxEdge||7680);const upscaleFrom=upscaleCosts.find(c=>c.credits!==null)?.credits??null;
 const refineUnit=priceOf(creditInfo,imageCostKey(PROVIDER,MODEL,TIER_SIZE[tierOfSize(ready?.upscale?undefined:ready?.size)]),PROVIDER);
 const resultBusy=busy||areaBusy||readingReferences||!!managingVisual||creatingFilm;
 const meta=(n:number|null,from?:boolean)=>n===null?null:<span className="ds-btn-meta">· {from?'from ':''}{creditWords(n)}</span>;
 const versions:Version[]=results.map((r,i)=>({id:r.id,n:results.length-i,src:r.status==='ready'?r.src:undefined,quality:visualQualityLabel(r)==='High detail'?'high':'standard',used:typeof r.credits==='number'?r.credits:null,provider:r.provider||'openai',at:when(r.createdAt),label:r.title,
  status:r.status==='ready'?'ready':r.status==='failed'?'failed':'working',
  stage:r.provider==='higgsfield'&&higgsDraft(r)?'Not started':r.provider==='higgsfield'&&higgsUnknown(r)?'Check original request':r.mine===false?'Started by someone in your company':'Creating your visual'}));
 const generateVerb=moodUpload?'Saving your reference…':linking&&!preparing?'Adding your link…':enlargingNow?'Enlarging to 8K…':preparing&&!busy?'Taking your view…':busy?'Generating…':'Generate key visual';
 // The result's line: the tool and a plain quality; never the engine (owner item 9).
 const resultLine=(r:Visual)=>r.upscale?<span className="ds-muted">Upscale · {visualQualityLabel(r)}{r.width?<> · {r.width} × {r.height}</>:null}</span>
  :<span className="ds-muted">{visualToolLabel(r)} · {visualQualityLabel(r)}{r.width?<> · {r.width} × {r.height}</>:null}</span>;
 // The last step ends when the picture has loaded.
 useEffect(()=>{if(progress?.phase==='finish'&&(!ready||loadedSrc===ready.src))setProgress(null)},[progress,ready,loadedSrc]);
 const placeholder=(r:Visual)=>r.provider==='higgsfield'
  ?<State kind={r.status==='failed'?'error':'empty'} icon={<Sparkles aria-hidden="true"/>} title={higgsDraft(r)?'Not started':higgsUnknown(r)?'Check original request':r.status==='failed'?'Generation could not finish':'Creating your visual'}
    actions={<>{higgsUnknown(r)&&<Button disabled={busy} onClick={()=>void imageAction(r,'recover')}>Recover original request</Button>}{higgsRunning(r)&&<Button disabled={busy} icon={<RefreshCw aria-hidden="true"/>} onClick={()=>void imageAction(r,'refresh')}>Refresh image</Button>}</>}>
    {r.error?plainProviderText(r.error):higgsDraft(r)?'This draft has not generated an image.':'Your request is saved. Open the Studio within seven days so the finished image can be saved to your library.'}</State>
  :r.status==='pending'?(r.mine===false
   ?<State kind="empty" icon={<RotateCw className="ds-spin-icon" aria-hidden="true"/>} title="Creating your visual"><span role="status">Someone in your company started this visual.<br/>It appears here when it is ready.</span></State>
   :progress&&progress.ids.includes(r.id)?<GenerationProgress phase={progress.phase} startedAt={progress.startedAt} fromView={progress.fromView} eightK={progress.eightK} src={progress.fromView?view.src||undefined:undefined}/>
   :<GenerationProgress phase="generate" startedAt={Date.parse(r.createdAt)||Date.now()}/>)
  :<State kind="error" title={r.jobStatus==='interrupted'?'Generation interrupted':'Generation could not finish'}>{r.error?plainProviderText(r.error):'Try again after checking your connection.'}</State>;
 async function imageAction(visual:Visual,action:string){if(working.current)return;working.current=true;setBusy(true);setError('');try{const data=await responseJson(await studioFetch(`/api/image-jobs/${visual.id}/${action}`,{method:'POST'}));putImage(data.visual)}catch(e){setError((e as Error).message)}finally{working.current=false;setBusy(false)}}
 const openFull=(items:MediaItem[],edit:boolean)=>setViewing({items,index:0,edit});
 const resultItem=(r:Visual):MediaItem=>({id:r.id,name:r.title,src:r.src,full:r.src,width:r.width,height:r.height});

 const carStage=<>
  {mode==='live'&&<div className="editor-visuals-car" hidden={stage!=='car'}>
   <ConfiguratorStage frame={0} frames={0} onFrame={()=>undefined}>
    <LiveFrame frameRef={iframeRef} url={configurator.url} name={configurator.name} visible={stage==='car'} badge={!preparing}/>
   </ConfiguratorStage>
   {progress?.phase==='view'&&stage==='car'&&<GenerationProgress overlay phase="view" startedAt={progress.startedAt} eightK={progress.eightK}/>}
  </div>}
  {mode!=='live'&&stage==='car'&&(view.src
   ?<figure className="editor-result">{/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
    <img crossOrigin="anonymous" src={view.src} alt={view.title}/><figcaption><span>Product reference · {view.title}</span><span className="ds-muted">{view.finish}</span></figcaption></figure>
   :<State kind="empty" icon={<Camera aria-hidden="true"/>} title={`Choose your view of ${configurator.name}`} actions={<Button kind="primary" onClick={()=>{setMode('live');setStage('car')}}>Open live configurator</Button>}>Open the live configurator and turn the car to the angle you want.</State>)}
 </>;

 const resultActions=ready&&<>
  {can('studio.area_edit')?<Button size="sm" kind="quiet" aria-pressed={areaOpen} icon={<Scissors aria-hidden="true"/>} disabled={areaBusy||readingReferences||busy} onClick={()=>{setAreaOpen(!areaOpen);setUpscaleOpen(false)}}>Area edit {meta(areaCost)}</Button>:<span className="ds-row">Area edit <UpsellChip feature="studio.area_edit" account={account}/></span>}
  {can('studio.upscale')?<Button size="sm" icon={<ZoomIn aria-hidden="true"/>} disabled={areaBusy||readingReferences||busy||enlargingNow} onClick={()=>{setUpscaleOpen(true);setAreaOpen(false)}}>Upscale {meta(upscaleFrom,true)}</Button>:<span className="ds-row">Upscale <UpsellChip feature="studio.upscale" account={account}/></span>}
  <Button size="sm" icon={<Wand2 aria-hidden="true"/>} disabled={busy||areaBusy||!mayChange} onClick={openRefine}>Refine {meta(refineUnit)}</Button>
  {/* Film is Coming soon (lib/tools.ts): its button shows again when the tool opens. */}
  {toolOpen('films')&&<Button size="sm" icon={<Film aria-hidden="true"/>} busy={creatingFilm} disabled={areaBusy||readingReferences||busy} onClick={()=>void createLaunchFilm()}>Launch film</Button>}
 </>;
 // Compare: with the reference, and with the car's view or the picture before an edit; each opens side by side.
 const compareWith=ready?compareOptions(ready):[];
 const editLink=ready?editorHref('visual',ready.id):null;
 const resultStage=stage==='result'&&<div className="editor-visuals-result">
  {!shown?<State kind="empty" icon={<ImagePlus aria-hidden="true"/>} title={historyLoading?'Loading your versions…':'No versions yet'}>Add a reference, then Generate.</State>
   :areaOpen&&ready?<AreaEditor key={ready.id} visual={ready} connected={!!status?.generation} onBusy={v=>{setAreaBusy(v);working.current=v}} onSaved={v=>{putImage(v);setCurrentId(v.id);setProvider(v.provider||'openai');setImageModel(v.model||OPENAI_IMAGE_MODEL);setRefinementImages([]);setRefinement('');refinementOwner.current=v.id;setAreaOpen(false);setCompareOpen(false);say('Area edit saved. Everything outside the selection is preserved.','ok')}}/>
   :shown.status==='ready'?<figure className="editor-result kv-result">
    <span className="kv-result-frame">
     <button type="button" className="kv-result-open" onClick={()=>openFull([resultItem(shown)],true)} aria-label={`View ${shown.title} full screen`} title="View full screen">
      {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
      <img crossOrigin="anonymous" src={shown.src} alt={shown.title} onLoad={()=>setLoadedSrc(shown.src)} onError={()=>setLoadedSrc(shown.src)}/>
      <span className="kv-ref-hint" aria-hidden="true"><Maximize2/>Full screen</span>
     </button>
     {progress&&(progress.phase==='upscale'&&progress.ids.includes(shown.id)||progress.phase==='finish'&&loadedSrc!==shown.src)&&<GenerationProgress overlay phase={progress.phase} startedAt={progress.startedAt} fromView={progress.fromView} eightK={progress.eightK}/>}
    </span>
    {ready&&<div className="kv-result-actions" role="group" aria-label="This version">
     {compareWith.map(o=><Button key={o.id} size="sm" icon={<Columns2 aria-hidden="true"/>} onClick={()=>setCompareOpen(o.id)}>{o.id==='inspiration'?'Compare with reference':o.id==='car'?'Compare with car':'Compare with before'}</Button>)}
     {resultActions}
     <span className="kv-result-actions-end">
      {editLink&&<Link className={buttonClass({size:'sm'})} href={editLink}><PenLine aria-hidden="true"/>Edit</Link>}
      <ImageDownload key={ready.id} src={ready.src} name={ready.title} label="Download" className={buttonClass({size:'sm'})}/>
     </span>
    </div>}
    <figcaption><span className="ds-truncate" title={shown.title}><b>{shown.title}</b></span>{resultLine(shown)}<CostBadge credits={typeof shown.credits==='number'?shown.credits:null} used provider={shown.provider||'openai'}/></figcaption>
    <SmartReviewView review={shown.areaEdit?undefined:shown.smartReview}/>
   </figure>
   :placeholder(shown)}
 </div>;

 const bar=<>
  <h1 className="ds-sr-only">Key visual</h1>
  <div className="ds-segmented editor-stage-switch" role="group" aria-label="Show">
   <button type="button" aria-pressed={stage==='car'} disabled={areaBusy} onClick={()=>{setStage('car');setAreaOpen(false)}}>Your car</button>
   <button type="button" aria-pressed={stage==='result'} disabled={areaBusy} onClick={()=>setStage('result')}>Result</button>
  </div>
  {configurators.length>1&&<label className="editor-visuals-car-pick"><span className="ds-sr-only">Car</span>
   <Select value={configurator.name} disabled={working8k||areaBusy} onChange={e=>{const c=configurators.find(x=>x.name===e.target.value);if(c)chooseConfigurator(c)}}>{configurators.map(c=><option key={c.id} value={c.name}>{c.name}</option>)}</Select></label>}
  <SaveToProject folders={project.folders} folderId={ready?project.folderOf('visual',ready.id):null} disabled={!ready||!project.ready||!!ready.lineup} onSave={f=>{if(ready)void project.save('visual',ready.id,f)}}/>
  <span className="editor-bar-actions">
   {stage==='result'&&ready&&<Button size="sm" kind="primary" icon={<Share2 aria-hidden="true"/>} onClick={()=>setShareOpen(true)}>Share</Button>}
   <Menu label="More actions" trigger={<MoreHorizontal aria-hidden="true"/>} size="sm">
    {ready&&<MenuItem icon={<Share2/>} onSelect={()=>setShareOpen(true)}>Share</MenuItem>}
    {ready&&mayChange&&<MenuItem icon={<ImagePlus/>} disabled={resultBusy||preparing} onSelect={()=>applyAsInspiration(ready)}>Use as reference</MenuItem>}
    {ready&&<MenuItem icon={<FileJson/>} onSelect={()=>downloadJson(ready,'nmesis-visual-details.json')}>Image details</MenuItem>}
    {ready&&<MenuSeparator/>}
    {status?.storage&&<MenuItem icon={<RefreshCw/>} disabled={historyLoading} onSelect={()=>void refreshResults()}>Refresh versions</MenuItem>}
    {status?.storage&&<MenuItem icon={<Trash2/>} disabled={!!managingVisual||busy} onSelect={()=>void openDeleted()}>Deleted images</MenuItem>}
    {status?.storage&&mayChange&&<MenuItem icon={<FolderSync/>} disabled={busy||cleaningEmpty} onSelect={()=>void cleanEmpty()}>{cleaningEmpty?'Removing empty drafts…':'Remove empty drafts'}</MenuItem>}
    <MenuItem icon={<Download/>} onSelect={exportBrief}>Export brief</MenuItem>
    {creditInfo?.usage&&<MenuSeparator/>}
    {creditInfo?.usage&&<MenuItem icon={<ChartNoAxesColumn/>} onSelect={()=>router.push('/usage')}>Usage</MenuItem>}
    {ready&&mayChange&&<><MenuSeparator/><MenuItem icon={<Trash2/>} danger disabled={resultBusy||preparing} onSelect={()=>void removeVisual(ready)}>{managingVisual===ready.id?'Deleting…':'Delete image'}</MenuItem></>}
   </Menu>
  </span>
 </>;

 // Why Generate cannot run here (the account and credits are checked by the editor), in plain words.
 const blocked:GenerateBlocker|null=status?.signedOut?{title:'Sign in to generate',body:'Your draft stays here.'}
  :!status?null
  :!status.generation?(status.ownKeys?{title:'Connect your AI key to generate',body:'Your company uses its own keys.',action:<Button size="sm" icon={<KeyRound aria-hidden="true"/>} onClick={()=>setConnectionOpen(true)}>Connect</Button>}
   :{title:'AI generation isn’t set up for your Studio yet',body:'Ask Nmesis to set it up.'})
  :!status.storage?{title:'Saving pictures isn’t available right now',body:'Ask Nmesis.'}
  :null;
 // The panel (owner items 7 and 12): the one reference with its link, then the quality. Nothing else.
 const settings=<>
  <KeyVisualReference item={reference} onFile={file=>void receiveMood(file)} onRemove={()=>{if(reference)removeReference(reference.key);setMoodUploadError('')}}
   onOpen={()=>{if(reference)openFull([{id:reference.key,name:reference.name,src:reference.thumb||reference.src,full:reference.src}],false)}}
   link={link} onLink={v=>{setLink(v);setLinkError('')}} onAddLink={v=>void addLink(v)} linking={linking}
   busy={moodUpload} error={moodUploadError||undefined} linkError={linkError||undefined} disabled={working8k||!mayChange}/>
  <OutputQuality value={tier} onChange={t=>{if(!working8k)setTier(t)}} costs={tierCosts} locked={tierLocks} disabled={working8k}/>
  {billing==='internal'&&<p className="ds-help">{costLabel(creditInfo,cost,PROVIDER)||'No credits are used.'}</p>}
 </>;
 // Why Generate can't run yet, in words (it stays focusable and says so, rule 19).
 const whyNot=!status?'Loading your Studio…':moodUpload?'Wait for the reference to finish uploading.':!reference&&!link.trim()?'Add a reference picture first.':null;

 const notices=<>
  <AccountNotices variant="ds"/>
  {error&&<Banner kind="bad" icon={<Info aria-hidden="true"/>}><span role="alert">{error}</span> <IconButton label="Dismiss message" size="sm" onClick={()=>setError('')}><X aria-hidden="true"/></IconButton></Banner>}
  {status?.signedOut&&<Banner icon={<LogIn aria-hidden="true"/>}>Sign in to save references and generate visuals. <a className="ds-link" href="/signin" target="_top">Sign in</a></Banner>}
 </>;

 return <WorkspaceFrame current="visuals" bleed notices={notices}>
  <EditorScreen tool="visuals" loading={!status} onTool={t=>{const href=EDITOR_TOOLS.find(x=>x.id===t)?.href;if(href&&t!=='visuals')router.push(href)}}
   bar={bar}
   stage={<>{carStage}{resultStage}</>}
   history={<div className="kv-history" data-reserve={!historyLoaded||undefined}>{historyError&&<p className="ds-error" role="alert">{historyError}</p>}<VersionStrip versions={versions} current={stage==='result'?shown?.id||null:null} onPick={pickVersion}/></div>}
   settings={settings}
   cost={cost} verb={generateVerb} busy={working8k||linking} onGenerate={startGenerate} blocked={blocked} payer={PROVIDER}
   why={whyNot}/>

  <Viewer items={viewing?.items||[]} index={viewing?viewing.index:null} onIndex={i=>setViewing(v=>v&&{...v,index:i})} onClose={()=>setViewing(null)}
   onEdit={viewing?.edit?item=>{const href=editorHref('visual',item.id);if(href)router.push(href)}:undefined} canEdit={item=>!!viewing?.edit&&!!editorHref('visual',item.id)}/>
  <Dialog open={trashOpen} onClose={()=>{if(!managingVisual)setTrashOpen(false)}} title="Deleted images">
   <p className="ds-help">Restore any image to your library. Original files stay available to existing edits and references.</p>
   {trashLoading?<p role="status">Loading deleted images…</p>:!deletedVisuals.length?<p>No deleted images.</p>
    :<ul className="editor-visuals-list" aria-label="Deleted images">{deletedVisuals.map(v=><li key={v.id}><span className="editor-visuals-thumb">{v.status==='ready'&&<>{/* eslint-disable-next-line @next/next/no-img-element -- private media */}
<img crossOrigin="anonymous" src={v.src} alt=""/></>}</span><b className="ds-truncate" title={v.title}>{v.title}</b>{mayChange&&<Button size="sm" busy={managingVisual===v.id} disabled={!!managingVisual&&managingVisual!==v.id} onClick={()=>void restoreDeleted(v)}>Restore image</Button>}</li>)}</ul>}
   {trashError&&<p role="alert" className="ds-error">{trashError}</p>}
  </Dialog>
  {ready&&<SharePanel open={shareOpen} onClose={()=>setShareOpen(false)} item={{kind:'visual',id:ready.id,title:ready.title,src:ready.src,mine:ready.mine!==false}}/>}
  <ConnectionSettings open={connectionOpen} onOpenChange={setConnectionOpen} status={status} onUpdate={refreshStatus}/>
  <Dialog open={upscaleOpen&&!!ready} onClose={()=>setUpscaleOpen(false)} title="Upscale" wide>
   {ready&&<div className="ds-stack">
    <p className="ds-help">{upscaleCosts.map(c=>c.credits===null?null:`${c.label} · ${creditWords(c.credits)}`).filter(Boolean).join(' · ')||'The cost shows before the upscale starts.'}</p>
    <UpscalePanel key={ready.id} visual={ready} onSaved={v=>{putImage(v);setCurrentId(v.id);setRefinementImages([]);setRefinement('');refinementOwner.current=v.id;setUpscaleOpen(false);setCompareOpen('original');say('Enlarged version saved. Your original is preserved.','ok')}}/>
   </div>}
  </Dialog>

  <Dialog open={!!compareOpen&&!!ready} onClose={()=>setCompareOpen(false)} title="Compare" wide>
   {ready&&compareOpen&&<VisualComparison key={ready.id+compareOpen} visual={ready} start={compareOpen}/>}
  </Dialog>

  <Dialog open={refineOpen&&!!ready} onClose={()=>{if(!readingReferences)setRefineOpen(false)}} title="Refine this version" wide
   footer={<Button kind="primary" icon={<Sparkles aria-hidden="true"/>} busy={busy} disabled={readingReferences||refinementImages.length>refinementReferenceLimit(PROVIDER,MODEL)||!status?.generation||!refinement.trim()} onClick={()=>{const parent=ready;if(!parent)return;setRefineOpen(false);void generate(parent)}}>Create refined version{meta(refineUnit)}</Button>}>
   {ready&&<div className="ds-stack">
    {can('studio.area_edit')&&<div><Button size="sm" icon={<Scissors aria-hidden="true"/>} disabled={busy||readingReferences} onClick={()=>{setRefineOpen(false);setStage('result');setAreaOpen(true);setUpscaleOpen(false)}}>Paint an area to refine {meta(areaCost)}</Button></div>}
    <RefinementReferences value={refinementImages} onChange={setRefinementImages} disabled={busy} limit={refinementReferenceLimit(PROVIDER,MODEL)} onPreparingChange={setReadingReferences}/>
    <Field label="What would you like to change?" count={{value:refinement.length,max:1000}}><Textarea rows={4} placeholder={refinementImages.length?'Use Reference 1 for the wheel details and Reference 2 for the material finish. Keep everything else unchanged…':'Match the reference shadows more closely, correct wheel details…'} value={refinement} onChange={e=>setRefinement(e.target.value)} maxLength={1000}/></Field>
    <p className="ds-help">Edits the version displayed in the canvas, preserving previous changes. Saves a new version and keeps this one.</p>
   </div>}
  </Dialog>
 </WorkspaceFrame>;
}
