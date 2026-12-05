// Where a configurator frame is kept, and what is kept with it. No imports and
// no I/O of its own (the caller passes the bucket): lib/studio-server.ts reads it
// for every picture, so a frame id finds its file wherever a tool reads a
// picture by id, and the generation routes read a frame's reference from here.
//
// A frame is the configurator's own picture, taken again from its reference
// whenever its file is gone ("keep the reference, expire the file", owner,
// 2026-12-03; docs/real-frames.md). So its files live apart from uploads and
// generated work, under a top-level prefix a bucket lifecycle rule expires on
// its own (docs/s3-setup.md, section 8):
//
//   frames/orgs/<org>/users/<user>/images/<id>     the working copy the tools send on
//   frames/orgs/<org>/users/<user>/originals/<id>  the lossless original
//
// The person's own storage prefix follows `frames/`, so the key still says whose
// it is. A lifecycle rule's prefix filter matches the start of a key only: under
// `orgs/<org>/users/<user>/frames/` one rule could not match every company's
// frames, and nothing under `orgs/` may ever expire. Frames kept before this
// change stay where they are (`images/`, `originals/`, plain UUID ids); nothing
// is moved and nothing is back-filled.
//
// Each file carries its reference (which car, trim, colour, lighting, view and
// frame; the interior's yaw, pitch and field of view) as S3 metadata, read
// server-side only. Every generation that uses a frame copies it from there.

/** A frame's id: `frame-` and a UUID. Uploads and generated work never start with `frame-`. */
export const FRAME_ID=/^frame-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isFrameId=(id:unknown):id is string=>typeof id==='string'&&FRAME_ID.test(id);
/** The bucket prefix every frame file is under: the lifecycle rule's filter. */
export const FRAMES_PREFIX='frames/';
/** A frame's file: the working copy (`images`) or the lossless original (`originals`), under the person's own storage prefix. */
export function frameKey(prefix:string,id:string,kind:'images'|'originals'='images'){
 if(!isFrameId(id))throw new Error('Not a frame id.');
 return FRAMES_PREFIX+prefix+kind+'/'+id;
}

/** What takes the same frame again: the configurator's state as the Studio read it (lib/studio-frame.ts parseFrameState). */
export type FrameReference={brand:string;model:string;view:string;frameIndex:number;frameCount?:number;trim?:string;colour?:string;lighting?:string;interaction?:string;variant?:string;
 /** The interior (behind INTERIOR_FROM_PANORAMA): the scene, where the person looked and the visible size. */scene?:string;yaw?:number;pitch?:number;hfov?:number;viewWidth?:number;viewHeight?:number};
/** A frame as a generation keeps it: its id and its reference. */
export type UsedFrame={id:string;reference:FrameReference};
const TEXT=['brand','model','view','trim','colour','lighting','interaction','variant','scene'] as const;
const NUMBER=['frameIndex','frameCount','yaw','pitch','hfov','viewWidth','viewHeight'] as const;
/** Only the reference's own fields, in one order. */
export function frameReference(state:FrameReference):FrameReference{
 const out:Record<string,unknown>={};
 for(const k of ['brand','model','trim','colour','lighting','view','frameIndex','frameCount','interaction','variant','scene','yaw','pitch','hfov','viewWidth','viewHeight'] as const)if(state[k]!==undefined)out[k]=state[k];
 return out as FrameReference;
}
// S3 metadata is ASCII only: the reference travels as base64url JSON.
export const encodeReference=(r:FrameReference)=>Buffer.from(JSON.stringify(frameReference(r)),'utf8').toString('base64url');
/** A reference read back from a frame file (written by this server): its fields and their types, or null. */
export function decodeReference(value:unknown):FrameReference|null{
 if(typeof value!=='string'||!value||value.length>2000)return null;
 let raw:unknown;
 try{raw=JSON.parse(Buffer.from(value,'base64url').toString('utf8'))}catch{return null/* not ours, or cut: no reference */}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>,out:Record<string,unknown>={};
 for(const k of TEXT)if(r[k]!==undefined){if(typeof r[k]!=='string'||(r[k] as string).length>80)return null;out[k]=r[k]}
 for(const k of NUMBER)if(r[k]!==undefined){if(typeof r[k]!=='number'||!Number.isFinite(r[k]))return null;out[k]=r[k]}
 if(!out.brand||!out.model||!out.view||!Number.isInteger(out.frameIndex))return null;
 return frameReference(out as FrameReference);
}
type Head={head(key:string):Promise<{customMetadata?:Record<string,string>}|null>};
/** A frame file's reference and size, or null when the file is gone. */
export async function storedFrame(store:Head,prefix:string,id:string){
 if(!isFrameId(id))return null;
 const head=await store.head(frameKey(prefix,id));if(!head)return null;
 const size=/^(\d+)x(\d+)$/.exec(head.customMetadata?.size||'');
 return {reference:decodeReference(head.customMetadata?.frame),width:size?Number(size[1]):0,height:size?Number(size[2]):0};
}
/** The frames among a generation's pictures, each with its reference (read from the frame's own file, never from the request). */
export async function framesUsed(store:Head,prefix:string,ids:unknown[]):Promise<UsedFrame[]>{
 const out:UsedFrame[]=[];
 for(const id of new Set(ids.filter(isFrameId))){const kept=await storedFrame(store,prefix,id);if(kept?.reference)out.push({id,reference:kept.reference})}
 return out;
}
