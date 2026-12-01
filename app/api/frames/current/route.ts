export const runtime='nodejs';
export const maxDuration=60;
import {bucket,context,fail,StudioError} from '@/lib/studio-server';
import {getDirectory} from '@/lib/accounts/directory';
import {configuratorApiOrigin} from '@/lib/car-pictures';
import {FrameError,NOT_CONNECTED,INTERIOR_NOT_YET,fetchFrame,finishLabel,interiorReady,panoramaView,parseFrameState,storeFrame,viewLabel,type FrameState} from '@/lib/studio-frame';

// "Use this view": the configurator's exact frame for the view the page last
// heard about (`studio:state`), kept in the person's storage like an upload.
// Order: sign-in and plan (context), the body, then the company may use this
// car (the same check as the car's picture: staff any live car, a client its
// own; otherwise 404 before anything is asked of the configurator), then the
// frame, server to server, with STUDIO_FRAME_SECRET. The secret never leaves
// this server: not in an answer, not in a log line.
export async function POST(request:Request){try{
 const ctx=await context(request,true);
 if(Number(request.headers.get('content-length')||0)>8_000)throw new StudioError('That request is too large.',413);
 const body=await request.json().catch(()=>null) as {state?:unknown}|null;
 let state:FrameState;try{state=parseFrameState(body?.state)}catch(e){if(e instanceof FrameError)throw new StudioError(e.message,e.status);throw e}
 const directory=getDirectory();if(!directory)throw new StudioError('The company list is not connected yet.',503);
 const cars=await directory.cars(ctx.account.staff?null:ctx.org);
 if(!cars.some(c=>c.brandId===state.brand&&c.modelId===state.model))throw new StudioError('That car isn’t here.',404);
 const interior=state.view==='interior';
 if(interior&&!interiorReady(state))throw new StudioError(INTERIOR_NOT_YET,422);
 const secret=(process.env.STUDIO_FRAME_SECRET||'').trim(),origin=configuratorApiOrigin();
 if(!secret||!origin)throw new StudioError(NOT_CONNECTED,503);
 const store=bucket(ctx.BUCKET);
 const frame=await fetchFrame({origin,secret,state});
 // The interior (behind its switch): the visible view drawn from the panorama with the configurator's own yaw, pitch and field of view.
 const kept=interior
  ?await storeFrame(store,ctx.prefix,await panoramaView(frame.bytes,{yaw:state.yaw!,pitch:state.pitch!,hfov:state.hfov!,width:state.viewWidth!,height:state.viewHeight!}))
  :await storeFrame(store,ctx.prefix,frame);
 return Response.json({...kept,source:frame.source,view:viewLabel(state),finish:finishLabel(state)},{headers:{'Cache-Control':'private, no-store'}});
}catch(e){return fail(e instanceof FrameError?new StudioError(e.message,e.status):e)}}
