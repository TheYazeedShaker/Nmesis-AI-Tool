export const runtime='nodejs';
export const maxDuration=60;
import {context,fail,StudioError} from '@/lib/studio-server';
import {FrameError,parseFrameState,type FrameState} from '@/lib/studio-frame';
import {takeFrame} from '@/lib/frame-take';

// "Use this view": the configurator's exact frame for the view the page last
// heard about (`studio:state`), kept under the frames prefix with its reference.
// Order: sign-in and plan (context), the body, then lib/frame-take.ts: the
// company may use this car (404 before anything is asked), the company's limits
// (429 with a plain sentence, before the configurator is asked), then the frame,
// server to server, with STUDIO_FRAME_SECRET, which never leaves this server.
// `restore` (a frame id): take a frame whose file is gone again from its
// reference, at its own id, through this same path and these same limits.
export async function POST(request:Request){try{
 const ctx=await context(request,true);
 if(Number(request.headers.get('content-length')||0)>8_000)throw new StudioError('That request is too large.',413);
 const body=await request.json().catch(()=>null) as {state?:unknown;restore?:unknown}|null;
 let state:FrameState;try{state=parseFrameState(body?.state)}catch(e){if(e instanceof FrameError)throw new StudioError(e.message,e.status);throw e}
 const taken=await takeFrame(ctx,state,{restore:body?.restore});
 return Response.json(taken,{headers:{'Cache-Control':'private, no-store'}});
}catch(e){return fail(e instanceof FrameError?new StudioError(e.message,e.status):e)}}
