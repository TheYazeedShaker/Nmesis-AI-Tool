import {createHash} from 'node:crypto';
import {getDirectory} from '@/lib/accounts/directory';
import {configuratorApiOrigin} from '@/lib/car-pictures';
import {bucket,StudioError,type RequestContext} from '@/lib/studio-server';
import {COUNTER_DOWN,countFrame,frameAllowance,giveBack,keptView,FrameLimitError} from '@/lib/frame-limits';
import {isFrameId,storedFrame,frameReference,type FrameReference} from '@/lib/frame-store';
import {CAR_GONE,FINISH_GONE} from '@/lib/frame-words';
import {FrameError,NOT_CONNECTED,INTERIOR_NOT_YET,fetchFrame,finishLabel,interiorReady,panoramaView,parseFrameState,storeFrame,viewLabel,type FrameState} from '@/lib/studio-frame';

// "Use this view" on the server: the configurator's exact frame for a state,
// kept under the frames prefix with its reference (lib/studio-frame.ts).
//
// Order: (sign-in, plan and the body are the route's) the company may use this
// car (staff any live car, a client its own; else 404), the interior's look
// angle (a configurator that doesn't send it yet: 422 in plain words) and the
// connection (nothing asked yet), then the company's limits (lib/frame-limits.ts:
// 429 with a plain sentence), and only then the configurator, server to server
// with STUDIO_FRAME_SECRET. The secret never leaves this server.
//
// The day counts each view once (lib/frame-limits.ts): the same view again that
// day (the same reference) is free for the day and still one of the minute's.
//
// `restore`: a frame whose file is gone (it expires) is taken again from its
// reference through this same path, counted the same way, and kept at its own
// id, so every generation, line-up, swap or story that holds the id works again.
// If the file is still there, it is answered as it is: nothing asked, nothing counted.
// If the car, or its colour or trim, is no longer there, it says so in words.

/** The day's key for a view (lib/frame-limits.ts): its reference, hashed. The same reference is the same view. */
export const frameViewKey=(state:FrameReference)=>createHash('sha256').update(JSON.stringify(frameReference(state))).digest('hex').slice(0,32);

export type TakenFrame={id:string;url:string;width:number;height:number;source:'master'|'web'|'unknown'|'kept';view:string;finish:string;reference:FrameReference;restored?:boolean};

export async function takeFrame(ctx:RequestContext,state:FrameState,{restore,log=(m:string,d?:Record<string,unknown>)=>console.info(m,JSON.stringify(d||{}))}:{restore?:unknown;log?:(message:string,detail?:Record<string,unknown>)=>void}={}):Promise<TakenFrame>{
 if(restore!==undefined&&restore!==null&&!isFrameId(restore))throw new StudioError('That view can’t be taken again.',400);
 const again=isFrameId(restore)?restore:undefined;
 const store=bucket(ctx.BUCKET);
 if(again){
  const kept=await storedFrame(store,ctx.prefix,again);
  if(kept){
   // The file's own reference names it; one the Studio can't read leaves the page's state to name it.
   let named:FrameState=state;if(kept.reference){try{named=parseFrameState(kept.reference)}catch{named=state}}
   return {id:again,url:'/api/assets/'+again,width:kept.width,height:kept.height,source:'kept',view:viewLabel(named),finish:finishLabel(named),reference:frameReference(named)};
  }
 }
 const directory=getDirectory();if(!directory)throw new StudioError('The company list is not connected yet.',503);
 const cars=await directory.cars(ctx.account.staff?null:ctx.org);
 if(!cars.some(c=>c.brandId===state.brand&&c.modelId===state.model))throw new StudioError(again?CAR_GONE:'That car isn’t here.',404);
 const interior=state.view==='interior';
 if(interior&&!interiorReady(state))throw new StudioError(INTERIOR_NOT_YET,422);
 const secret=(process.env.STUDIO_FRAME_SECRET||'').trim(),origin=configuratorApiOrigin();
 if(!secret||!origin)throw new StudioError(NOT_CONNECTED,503);
 // The company's limits, counted before the configurator is asked for anything.
 if(!ctx.DB)throw new StudioError(COUNTER_DOWN,503);
 const db=ctx.DB;
 let counted;
 try{counted=await countFrame(db,ctx.org,frameAllowance({org:ctx.account.org,entitlements:ctx.entitlements}),{view:frameViewKey(state)})}
 catch(e){if(e instanceof FrameLimitError){if(e.status===429)log('Frame limit reached',{org:ctx.org,limit:e.limit});throw new StudioError(e.message,e.status)}throw e}
 try{
  const frame=await fetchFrame({origin,secret,state});
  const reference=frameReference(state);
  // The interior: the scene's panorama came back; the visible view is drawn from it with the configurator's own yaw, pitch,
  // field of view and visible aspect (lib/studio-frame.ts panoramaView), and that picture is what is kept.
  const shaped=interior?await panoramaView(frame.bytes,{yaw:state.yaw!,pitch:state.pitch!,hfov:state.hfov!,width:state.viewWidth!,height:state.viewHeight!}):frame;
  const kept=await storeFrame(store,ctx.prefix,shaped,{reference,...again?{id:again}:{}});
  // Kept: the view is today's, so taking it again today is free (it is counted once).
  await keptView(db,ctx.org,counted);
  if(again)log('Frame taken again',{org:ctx.org});
  else if('free' in counted&&counted.free)log('Frame view taken again today, free for the day',{org:ctx.org});
  return {...kept,source:frame.source,view:viewLabel(state),finish:finishLabel(state),reference,...again?{restored:true}:{}};
 }catch(e){
  // Not sent, or not kept: the view goes back to the day (the minute keeps it).
  await giveBack(db,ctx.org,counted);
  if(again&&e instanceof FrameError&&e.reason)throw new FrameError(FINISH_GONE,422);
  throw e;
 }
}
