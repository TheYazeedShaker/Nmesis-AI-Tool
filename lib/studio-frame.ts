import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {encodeReference,frameKey,isFrameId,type FrameReference} from './frame-store.ts';

// The configurator's real frame (replaces every screenshot of the configurator).
//
// The configurator, framed with `?studio=1`, posts `studio:state` (which car,
// trim, colour, lighting, view and frame are on screen) to the Studio's page.
// "Use this view" sends that state to POST /api/frames/current, which checks
// the company may use the car and then asks the configurator's own server for
// that exact frame, server to server: POST <configurator>/api/studio/frame with
// `Authorization: Bearer <STUDIO_FRAME_SECRET>`. The secret is a server-only
// variable: never sent to a browser, never logged, never in an error.
//
// The frame is kept in the person's storage under its own prefix (lib/frame-store.ts):
// `frames/<prefix>images/<id>` (the working copy the tools send on) and
// `frames/<prefix>originals/<id>` (lossless), both at the frame's own pixel size.
// The files may expire (a bucket rule on `frames/`); the frame's reference (which
// car, trim, colour, lighting, view and frame) is kept with the file and with every
// generation that used it, and takes the same frame again when the file is gone. A master frame is a PNG and is kept byte for byte; a
// web frame is the bucket's AVIF and becomes a lossless PNG (sharp), because
// the tools and the providers don't take AVIF. Nothing is ever resized or cropped.
//
// Pure apart from sharp: no environment, no storage; the route owns those.

import {NOT_CONNECTED,INTERIOR_NOT_YET} from './frame-words.ts';
export {NOT_CONNECTED,INTERIOR_NOT_YET};
export const FRAME_ENDPOINT='/api/studio/frame';
export const MAX_FRAME_BYTES=50*1024*1024;
export const FRAME_TIMEOUT_MS=30_000;
/** The working copy stays under this (the tools' prepared-reference size); never by resizing. */
export const WORKING_BYTES=3_000_000;

const ID=/^[A-Za-z0-9_-]{1,64}$/;
const WORD=/^[\p{L}\p{N} _.()&+-]{1,80}$/u;
const VIEWS=['exterior','interior','interaction','daynight'] as const;
export type FrameView=typeof VIEWS[number];

/** What the configurator said is on screen (only these fields; anything else it sends is dropped). */
export type FrameState={
 brand:string;model:string;view:FrameView;frameIndex:number;frameCount?:number;
 trim?:string;colour?:string;lighting?:string;interaction?:string;variant?:'day'|'night';
 /** Interior only: the scene and where the person looks in it (docs/configurator-interior-bridge.md); see INTERIOR_FIELDS. */
 scene?:string;yaw?:number;pitch?:number;hfov?:number;viewWidth?:number;viewHeight?:number;
};

export class FrameError extends Error{
 status:number;
 /** The configurator had no frame for that state (404), or couldn't read it (400): when taking a gone frame again, its colour or trim is gone. */
 reason?:'no-frame'|'unreadable';
 constructor(message:string,status:number,reason?:'no-frame'|'unreadable'){super(message);this.name='FrameError';this.status=status;if(reason)this.reason=reason}
}
const bad=(message:string)=>new FrameError(message,400);

const word=(raw:Record<string,unknown>,key:string)=>{
 const v=raw[key];if(v===undefined||v===null||v==='')return undefined;
 if(typeof v!=='string'||!WORD.test(v.trim()))throw bad('The configurator sent a view the Studio can’t read.');
 return v.trim();
};
const whole=(raw:Record<string,unknown>,key:string,min:number,max:number,required=false)=>{
 const v=raw[key];if(v===undefined||v===null){if(required)throw bad('The configurator sent a view the Studio can’t read.');return undefined}
 if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)throw bad('The configurator sent a view the Studio can’t read.');
 return v;
};
const angle=(raw:Record<string,unknown>,key:string,min:number,max:number)=>{
 const v=raw[key];if(v===undefined||v===null)return undefined;
 if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw bad('The configurator sent a view the Studio can’t read.');
 return v;
};

/** The state from the page, checked field by field (the page is not trusted: the route still checks the car is the company's). */
export function parseFrameState(input:unknown):FrameState{
 if(!input||typeof input!=='object'||Array.isArray(input))throw bad(NOT_CONNECTED);
 const raw=input as Record<string,unknown>;
 const brand=typeof raw.brand==='string'?raw.brand.trim():'',model=typeof raw.model==='string'?raw.model.trim():'';
 if(!ID.test(brand)||!ID.test(model))throw bad('The configurator sent a view the Studio can’t read.');
 const view=typeof raw.view==='string'?raw.view.trim().toLowerCase():'';
 if(!(VIEWS as readonly string[]).includes(view))throw bad('The configurator sent a view the Studio can’t read.');
 const variant=word(raw,'variant')?.toLowerCase();
 if(variant!==undefined&&variant!=='day'&&variant!=='night')throw bad('The configurator sent a view the Studio can’t read.');
 // The interior is a panorama, not a frame of a sequence: a configurator that sends no frameIndex there is on "frame 1".
 const frameIndex=view==='interior'&&(raw.frameIndex===undefined||raw.frameIndex===null)?1:whole(raw,'frameIndex',1,10_000,true)!;
 const state:FrameState={brand,model,view:view as FrameView,frameIndex};
 const optional={
  // 0 is "not known yet": the configurator says studio:ready before its frames have loaded (seen on the Preview).
  frameCount:raw.frameCount===0?undefined:whole(raw,'frameCount',1,10_000),trim:word(raw,'trim'),colour:word(raw,'colour')??word(raw,'color'),lighting:word(raw,'lighting'),
  interaction:word(raw,'interaction'),variant:variant as FrameState['variant'],
  scene:word(raw,'scene'),yaw:lookAngle(angle(raw,'yaw',-360,360),true),pitch:lookAngle(angle(raw,'pitch',-90,90)),hfov:lookAngle(angle(raw,'hfov',1,179)),
  viewWidth:whole(raw,'viewWidth',1,16_384),viewHeight:whole(raw,'viewHeight',1,16_384),
 };
 for(const [k,v] of Object.entries(optional))if(v!==undefined)(state as Record<string,unknown>)[k]=v;
 // The visible aspect: a panorama viewer is never narrower or wider than 1:4 or 4:1.
 if(state.viewWidth&&state.viewHeight&&(state.viewWidth/state.viewHeight>4||state.viewHeight/state.viewWidth>4))throw bad('The configurator sent a view the Studio can’t read.');
 return state;
}
/** One spelling for one look angle (the same view is the same reference, so the day counts it once): two decimals, and yaw in [-180, 180). */
function lookAngle(v:number|undefined,wrap=false){
 if(v===undefined)return undefined;
 let a=Math.round(v*100)/100;
 if(wrap){a=((a+180)%360+360)%360-180;a=Math.round(a*100)/100}
 return Object.is(a,-0)?0:a;
}

/** The fields the configurator's endpoint reads (docs/real-frames.md); nothing else leaves the Studio.
 *  On the interior also the scene, whose panorama the endpoint answers; never where the person looks (the Studio draws that). */
export function endpointBody(state:FrameState){
 const {brand,model,trim,colour,lighting,view,frameIndex,frameCount,interaction,variant}=state;
 const scene=view==='interior'?state.scene:undefined;
 return {state:Object.fromEntries(Object.entries({brand,model,trim,colour,lighting,view,frameIndex,frameCount,interaction,variant,scene}).filter(([,v])=>v!==undefined))};
}

// ─── The interior ────────────────────────────────────────────────────────────
// The configurator's interior is a 360° panorama in its own viewer, not a frame out of a
// sequence: there is no "this frame" in the bucket, only the whole sphere. So the
// configurator says which scene is on screen and where the person looks in it
// (INTERIOR_FIELDS, docs/configurator-interior-bridge.md), its endpoint answers
// the interior with that scene's equirectangular panorama, and the Studio draws
// exactly the visible view from it (panoramaView), on this server with sharp.
// A configurator that doesn't send these fields yet is not guessed at: the
// interior says plainly that it isn't connected (INTERIOR_NOT_YET).
export const INTERIOR_FIELDS=['scene','yaw','pitch','hfov','viewWidth','viewHeight'] as const;
export function interiorReady(state:FrameState){
 return state.view==='interior'&&typeof state.scene==='string'&&[state.yaw,state.pitch,state.hfov,state.viewWidth,state.viewHeight].every(v=>typeof v==='number');
}

/** The interior picture's size: the visible aspect, at the panorama's own detail (its pixels per degree at the centre of the view),
 *  long side at least 1920 where that is at most twice the panorama's detail (never under 1024), and at most 3840. */
export const INTERIOR_LONG={min:1024,target:1920,max:3840} as const;
export function interiorSize(panoramaWidth:number,view:{hfov:number;width:number;height:number}){
 const aspect=view.width/view.height;
 // A rectilinear view W wide over hfov has W/(2·tan(hfov/2)) pixels per radian at its centre; the panorama has PW/(2π).
 const nativeWidth=panoramaWidth*Math.tan(view.hfov*Math.PI/360)/Math.PI;
 const native=Math.max(nativeWidth,nativeWidth/aspect);
 const long=Math.round(Math.min(INTERIOR_LONG.max,Math.max(INTERIOR_LONG.min,native,Math.min(INTERIOR_LONG.target,2*native))));
 return aspect>=1?{width:long,height:Math.max(1,Math.round(long/aspect))}:{width:Math.max(1,Math.round(long*aspect)),height:long};
}

/** The visible view of an equirectangular panorama (a full sphere, 2:1), as a panorama viewer draws it: yaw and pitch in degrees
 *  (yaw 0 is the panorama's centre column, positive turns right; positive pitch looks up), hfov the horizontal field of view in
 *  degrees, the vertical one following from the visible aspect (width × height). Bilinear, across the seam at ±180°. */
export async function panoramaView(panorama:Uint8Array,view:{yaw:number;pitch:number;hfov:number;width:number;height:number}){
 const meta=await sharp(panorama,{limitInputPixels:300_000_000}).metadata().catch(()=>null);
 if(!meta?.width||!meta.height)throw new FrameError('The configurator sent a picture the Studio can’t open.',502);
 if(Math.abs(meta.width/meta.height-2)>0.02)throw new FrameError('The configurator sent an interior picture that isn’t a full 360° panorama.',502);
 const {width:W,height:H}=interiorSize(meta.width,view);
 const rad=Math.PI/180,tx=Math.tan(view.hfov*rad/2),ty=tx*H/W;
 // A panorama far larger than the view needs is reduced first (sharp, lanczos): less to decode, and no aliasing in the sampling.
 const needed=Math.ceil(W*Math.PI/tx);
 let image=sharp(panorama,{limitInputPixels:300_000_000}).removeAlpha().toColourspace('srgb');
 if(meta.width>needed*1.5)image=image.resize(2*Math.ceil(needed*1.25/2),Math.ceil(needed*1.25/2),{fit:'fill'});
 const {data,info}=await image.raw().toBuffer({resolveWithObject:true});
 const PW=info.width,PH=info.height,C=info.channels;
 const out=Buffer.alloc(W*H*3);
 const cy=Math.cos(view.yaw*rad),sy=Math.sin(view.yaw*rad),cp=Math.cos(view.pitch*rad),sp=Math.sin(view.pitch*rad);
 const xs=new Float64Array(W);for(let i=0;i<W;i++)xs[i]=(2*(i+.5)/W-1)*tx;
 for(let j=0;j<H;j++){
  const y=(1-2*(j+.5)/H)*ty;
  // Pitch about the x axis, then yaw about the vertical.
  const dy=y*cp+sp,z1=-y*sp+cp;
  for(let i=0;i<W;i++){
   const x=xs[i],dx=x*cy+z1*sy,dz=-x*sy+z1*cy;
   const u=(Math.atan2(dx,dz)/(2*Math.PI)+.5)*PW-.5,v=(.5-Math.atan2(dy,Math.hypot(dx,dz))/Math.PI)*PH-.5;
   const u0=Math.floor(u),v0=Math.floor(v),fu=u-u0,fv=v-v0;
   // Columns wrap (the seam at ±180°); rows stop at the poles.
   const a=((u0%PW)+PW)%PW,b=(a+1)%PW,r0=Math.min(PH-1,Math.max(0,v0))*PW,r1=Math.min(PH-1,Math.max(0,v0+1))*PW;
   const p00=(r0+a)*C,p01=(r0+b)*C,p10=(r1+a)*C,p11=(r1+b)*C,o=(j*W+i)*3;
   for(let c=0;c<3;c++){
    const top=data[p00+c]*(1-fu)+data[p01+c]*fu,bottom=data[p10+c]*(1-fu)+data[p11+c]*fu;
    out[o+c]=Math.round(top*(1-fv)+bottom*fv);
   }
  }
 }
 return {bytes:await sharp(out,{raw:{width:W,height:H,channels:3}}).png().toBuffer(),contentType:'image/png',width:W,height:H};
}

// ─── The configurator's server ───────────────────────────────────────────────
type Fetch=typeof fetch;
export type FetchedFrame={bytes:Uint8Array;contentType:'image/png'|'image/avif'|'image/jpeg';width:number;height:number;source:'master'|'web'|'unknown'};

async function readLimited(r:Response,limit:number){
 const length=Number(r.headers.get('content-length')||0);
 if(length>limit)throw new FrameError('That frame is larger than the Studio takes.',502);
 const body=new Uint8Array(await r.arrayBuffer());
 if(body.byteLength>limit)throw new FrameError('That frame is larger than the Studio takes.',502);
 return body;
}

/** Asks the configurator's server for the exact frame. Every refusal is a plain sentence; the secret is only in the request header. */
export async function fetchFrame({origin,secret,state,fetchImpl=fetch,timeoutMs=FRAME_TIMEOUT_MS,log=(m:string,d:Record<string,unknown>)=>console.warn(m,JSON.stringify(d))}:{
 origin:string;secret:string;state:FrameState;fetchImpl?:Fetch;timeoutMs?:number;log?:(message:string,detail:Record<string,unknown>)=>void;
}):Promise<FetchedFrame>{
 let r:Response;
 try{
  r=await fetchImpl(origin+FRAME_ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json',Accept:state.view==='interior'?'image/png, image/avif, image/jpeg':'image/png, image/avif'},
   body:JSON.stringify(endpointBody(state)),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeoutMs)});
 }catch(e){
  log('Configurator frame not reached',{view:state.view,reason:e instanceof Error?e.name:'unknown'});
  throw new FrameError('The configurator didn’t answer. Try again in a moment.',504);
 }
 if(!r.ok){
  // The configurator's own sentence stays in the log (it can name its folders); the person gets one of ours.
  log('Configurator frame refused',{view:state.view,status:r.status});
  await r.body?.cancel().catch(()=>undefined);
  if(r.status===401||r.status===503||r.status===405)throw new FrameError(NOT_CONNECTED,503);
  if(r.status===422)throw new FrameError(INTERIOR_NOT_YET,422);
  if(r.status===404)throw new FrameError('The configurator has no frame for this view. Turn the car a little, then use this view again.',422,'no-frame');
  if(r.status===429)throw new FrameError('Too many views at once. Try again in a minute.',429);
  if(r.status===400)throw new FrameError('The configurator sent a view the Studio can’t read.',422,'unreadable');
  throw new FrameError('The configurator didn’t send the frame. Try again in a moment.',502);
 }
 const bytes=await readLimited(r,MAX_FRAME_BYTES);
 const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 // An interior panorama may also be a JPEG (panorama viewers commonly use them); it is only ever read here, never kept.
 const sniffed=isPng(bytes)?'image/png':isAvif(bytes)?'image/avif':state.view==='interior'&&isJpeg(bytes)?'image/jpeg':null;
 if(!sniffed||(type&&type!==sniffed)){log('Configurator frame not a picture',{view:state.view,type});throw new FrameError('The configurator sent something that isn’t a picture.',502)}
 const meta=await sharp(bytes,{limitInputPixels:300_000_000}).metadata().catch(()=>null);
 if(!meta?.width||!meta.height)throw new FrameError('The configurator sent a picture the Studio can’t open.',502);
 const said=/^(\d+)x(\d+)$/.exec(r.headers.get('x-frame-size')||'');
 if(said&&(Number(said[1])!==meta.width||Number(said[2])!==meta.height)){log('Configurator frame size differs',{view:state.view});throw new FrameError('The configurator sent a frame of another size than it said.',502)}
 const source=r.headers.get('x-frame-source');
 return {bytes,contentType:sniffed,width:meta.width,height:meta.height,source:source==='master'||source==='web'?source:'unknown'};
}

export const isPng=(b:Uint8Array)=>b.length>24&&b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47&&b[4]===0x0d&&b[5]===0x0a&&b[6]===0x1a&&b[7]===0x0a;
export const isJpeg=(b:Uint8Array)=>b.length>3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff;
export const isAvif=(b:Uint8Array)=>b.length>32&&String.fromCharCode(...b.subarray(4,8))==='ftyp'&&/^avi[fs]$/.test(String.fromCharCode(...b.subarray(8,12)));

/** The files kept for a frame: the lossless original and the working copy, both at the frame's own size. */
export async function frameFiles(frame:{bytes:Uint8Array;contentType:string;width:number;height:number}){
 const original=frame.contentType==='image/png'?Buffer.from(frame.bytes):await sharp(frame.bytes,{limitInputPixels:300_000_000}).png().toBuffer();
 let working:Buffer=original,workingType='image/png';
 if(original.length>WORKING_BYTES){
  for(const quality of [95,90,85,80]){
   working=await sharp(original,{limitInputPixels:300_000_000}).webp({quality,effort:4}).toBuffer();workingType='image/webp';
   if(working.length<=WORKING_BYTES)break;
  }
 }
 for(const file of [original,working]){
  const m=await sharp(file,{limitInputPixels:300_000_000}).metadata();
  if(m.width!==frame.width||m.height!==frame.height)throw new FrameError('The frame could not be kept at its own size.',500);
 }
 return {original,working,workingType};
}

// ─── The reference ───────────────────────────────────────────────────────────
// Its type, its encoding as the file's metadata, and reading it back are in lib/frame-store.ts (no imports, so every route may read it).
export {frameReference,framesUsed,storedFrame,decodeReference,encodeReference,type FrameReference,type UsedFrame} from './frame-store.ts';
export const newFrameId=()=>'frame-'+randomUUID();

type Store={put(key:string,value:Uint8Array|Buffer,options?:{httpMetadata?:{contentType?:string};customMetadata?:Record<string,string>}):Promise<unknown>};
/** Keeps the frame under the frames prefix (lib/frame-store.ts) with its reference and size; `id` restores a gone frame at its own id. */
export async function storeFrame(store:Store,prefix:string,frame:{bytes:Uint8Array;contentType:string;width:number;height:number},{reference,id=newFrameId()}:{reference:FrameReference;id?:string}){
 if(!isFrameId(id))throw new FrameError('That frame can’t be kept.',400);
 const {original,working,workingType}=await frameFiles(frame);
 const customMetadata={frame:encodeReference(reference),size:frame.width+'x'+frame.height};
 await store.put(frameKey(prefix,id,'originals'),original,{httpMetadata:{contentType:'image/png'},customMetadata});
 await store.put(frameKey(prefix,id,'images'),working,{httpMetadata:{contentType:workingType},customMetadata});
 return {id,url:'/api/assets/'+id,width:frame.width,height:frame.height};
}
/** A short name for the view, for the tools' labels ("Exterior · frame 12 of 81"). */
export function viewLabel(state:FrameState){
 const name={exterior:'Exterior',interior:'Interior',interaction:'Interaction',daynight:state.variant==='night'?'Night':'Day'}[state.view];
 // The interior has no frame of a sequence: its scene names it ("Interior · front seat").
 // A configurator that names its scenes "<interior>__<theme>__<seat>" gets the interior and the seat ("Interior · grey front seat").
 if(state.view==='interior'){
  if(!state.scene)return name;
  const parts=state.scene.split('__');
  const shown=parts.length===3?`${parts[0]} ${parts[2]}`:state.scene;
  return `${name} · ${shown.replace(/[_-]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/\s+/g,' ').trim().toLowerCase()}`;
 }
 return state.frameCount?`${name} · frame ${state.frameIndex} of ${state.frameCount}`:`${name} · frame ${state.frameIndex}`;
}
export function finishLabel(state:FrameState){
 return [state.trim,state.colour?.replace(/_/g,' '),state.lighting].filter(Boolean).join(' · ');
}
