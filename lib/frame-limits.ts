// How many views a company may take from the configurator ("Use this view",
// POST /api/frames/current), and the one counter that holds it (owner, 2026-12-03).
//
// The config: change the numbers here, nowhere else.
//   - per minute: 60 per company (org), whoever takes them;
//   - per day (UTC): the plan's own `studio.frames_per_day` when it has a whole
//     number there (the admin's Plans page or a company override), otherwise the
//     defaults below by plan;
//   - Nmesis's own workspace (kind `internal`) is not limited: staff there are
//     counted (one row, for the record) but never refused. Staff working inside a
//     client's Studio count against that client, like everyone else in it.
// The configurator's own server keeps its 60 a minute per network as the
// Studio-wide ceiling; nothing here changes it.
//
// The counter is one row per company per day (studio.frame_counts, migration
// 0014), written by one atomic upsert in the request itself: it adds the view
// only while both limits allow it, so two requests at once can never both take
// the last one. No timers and no jobs: a new minute or a new day is simply a
// different value in the same statement. A view the configurator didn't send
// is given back to the day (the minute keeps it: it still asked the configurator).
//
// The day counts distinct views, not requests (owner, 2026-12-06): a view is its
// reference (car, trim, colour, lighting, view, frame; the interior's look angle),
// and each one the Studio kept is recorded for the day (studio.frame_views,
// migration 0015). Taking the same view again that day is free for the day; the
// minute still counts every request. Two requests for the same new view at once
// each hold one of the day's views until one is kept; the other gives its back.
//
// Pure apart from the database handle the caller passes; no environment.

import type {Entitlements} from './accounts/plan.ts';

export const FRAME_LIMITS={
 perMinute:60,
 perDay:{starter:50,growth:200,enterprise:1000} as Record<string,number>,
 /** A plan the table doesn't name (a custom one) gets the smallest allowance. */
 unknownPlan:'starter',
} as const;
/** The plan entitlement that overrides the default. Both spellings are read; the dotted one, like every other `studio.*` key, wins. */
export const FRAMES_PER_DAY_KEYS=['studio.frames_per_day','studio_frames_per_day'] as const;
/** Bound for "no limit" (the counter's columns are 32-bit in SQLite's eyes as well). */
const NONE=2_147_483_647;

/** The day's allowance from the plan: its own whole number when it has one, else the default for its plan. */
export function framesPerDay(e:Pick<Entitlements,'planId'|'planName'|'features'>):number{
 for(const key of FRAMES_PER_DAY_KEYS){
  const v=e.features[key];
  if(typeof v==='number'&&Number.isInteger(v)&&v>=0)return Math.min(v,NONE);
 }
 const plan=[e.planId,e.planName].map(x=>(x||'').trim().toLowerCase()).find(x=>x in FRAME_LIMITS.perDay);
 return FRAME_LIMITS.perDay[plan||FRAME_LIMITS.unknownPlan];
}

export type FrameAllowance={exempt:boolean;perDay:number;perMinute:number};
/** The limits for the company the request works in (the org of the request, never the person). */
export function frameAllowance(ctx:{org:{kind:string};entitlements:Entitlements}):FrameAllowance{
 if(ctx.org.kind==='internal')return {exempt:true,perDay:NONE,perMinute:NONE};
 return {exempt:false,perDay:framesPerDay(ctx.entitlements),perMinute:FRAME_LIMITS.perMinute};
}

const count=(n:number)=>n.toLocaleString('en-GB');
export const dailyMessage=(perDay:number)=>`Your company has used today’s ${count(perDay)} ${perDay===1?'view':'views'} from the configurator. More tomorrow, or ask Nmesis to raise it.`;
export const minuteMessage=(perMinute:number)=>`Your company has taken ${count(perMinute)} views from the configurator in the last minute. Try again in a minute.`;
export const COUNTER_DOWN='The Studio couldn’t check today’s views from the configurator. Try again in a moment.';

/** The counter's day (UTC) and minute (since the epoch) for a time. */
export const frameDay=(now:number)=>new Date(now).toISOString().slice(0,10);
export const frameMinute=(now:number)=>Math.floor(now/60_000);

// Adds one view for the company only while the day and the minute both have room.
// A new minute starts its count again at 1; a new day is a new row. No row comes
// back when either limit is reached, and nothing is written then. An allowance of
// 0 writes nothing, the day's first view included (the insert itself is guarded).
export const COUNT_FRAME_SQL=`INSERT INTO frame_counts(org_id,day,used,minute,minute_used,updated_at) SELECT CAST(? AS TEXT),CAST(? AS TEXT),1,CAST(? AS BIGINT),1,CAST(? AS BIGINT) WHERE CAST(? AS INTEGER)>0
 ON CONFLICT(environment,org_id,day) DO UPDATE SET
  used=frame_counts.used+1,
  minute_used=CASE WHEN frame_counts.minute=excluded.minute THEN frame_counts.minute_used+1 ELSE 1 END,
  minute=excluded.minute,
  updated_at=excluded.updated_at
 WHERE frame_counts.used<CAST(? AS INTEGER) AND (frame_counts.minute<>excluded.minute OR frame_counts.minute_used<CAST(? AS INTEGER))
 RETURNING used,minute_used`;
// A view the company already took today (studio.frame_views, migration 0015): one more of the
// minute's, nothing for the day. No row when the view isn't there yet, or the minute is full.
export const TAKEN_AGAIN_SQL=`UPDATE frame_counts SET
  minute_used=CASE WHEN minute=CAST(? AS BIGINT) THEN minute_used+1 ELSE 1 END,
  minute=CAST(? AS BIGINT),
  updated_at=CAST(? AS BIGINT)
 WHERE org_id=? AND day=? AND CAST(? AS INTEGER)>0
  AND (minute<>CAST(? AS BIGINT) OR minute_used<CAST(? AS INTEGER))
  AND EXISTS(SELECT 1 FROM frame_views WHERE frame_views.environment=frame_counts.environment AND frame_views.org_id=frame_counts.org_id AND frame_views.day=frame_counts.day AND frame_views.view_key=?)
 RETURNING used,minute_used`;
// A new view, once the configurator sent it and the Studio kept it. No row back: another
// request kept the same view first (that one holds the day's count).
export const KEEP_VIEW_SQL=`INSERT INTO frame_views(org_id,day,view_key,created_at) VALUES(?,?,?,CAST(? AS BIGINT))
 ON CONFLICT(environment,org_id,day,view_key) DO NOTHING RETURNING view_key`;
export const READ_COUNT_SQL='SELECT used,minute,minute_used FROM frame_counts WHERE org_id=? AND day=?';
export const READ_VIEW_SQL='SELECT view_key FROM frame_views WHERE org_id=? AND day=? AND view_key=?';
export const GIVE_BACK_SQL='UPDATE frame_counts SET used=used-1 WHERE org_id=? AND day=? AND used>0';
/** A view's key: 32 hex characters of a hash of its reference (lib/frame-take.ts). */
export const VIEW_KEY=/^[0-9a-f]{32}$/;

type Db={prepare(sql:string):{bind(...v:unknown[]):{first<T=Record<string,unknown>>():Promise<T|null>;run():Promise<unknown>}}};
export class FrameLimitError extends Error{
 status:number;limit:'day'|'minute'|'counter';
 constructor(message:string,status:number,limit:'day'|'minute'|'counter'){super(message);this.name='FrameLimitError';this.status=status;this.limit=limit}
}
// Before migration 0014: Postgres 42P01 'relation "frame_counts" does not exist', SQLite 'no such table: frame_counts'.
export const missingCounter=(e:unknown)=>{const m=e instanceof Error?e.message:String(e);return /frame_counts/i.test(m)&&/does not exist|no such table/i.test(m)};
// Before migration 0015: the same words for frame_views.
export const missingViews=(e:unknown)=>{const m=e instanceof Error?e.message:String(e);return /frame_views/i.test(m)&&/does not exist|no such table/i.test(m)};
const errorName=(e:unknown)=>e instanceof Error?e.name:'UnknownError';
const warned={counter:false,views:false};
const waitingFor0015=(log:(m:string)=>void)=>{if(!warned.views){warned.views=true;log('Frame limits wait for migration 0015: every view is counted, the same one again too.')}};

/** One request's place in the count. `free`: a view the company already took today (the minute only).
 *  `view`: a new view, counted for the day; keptView() records it once the Studio kept it. */
export type Counted={day:string;used:number;minuteUsed:number;view?:string;free?:true}|{day:string;uncounted:true};
/** Counts one view for the company, or throws FrameLimitError (429 with the sentence the panel shows).
 *  `view` (its key, VIEW_KEY): the day counts each view once; the same view again that day is free
 *  for the day and still one of the minute's. Without it, every request counts (as before 0015). */
export async function countFrame(db:Db,org:string,allowance:FrameAllowance,{view,now=Date.now(),log=(m:string)=>console.error(m)}:{view?:string;now?:number;log?:(message:string)=>void}={}):Promise<Counted>{
 const day=frameDay(now),minute=frameMinute(now);
 if(allowance.perDay<1)throw new FrameLimitError(dailyMessage(allowance.perDay),429,'day');
 let key=view&&VIEW_KEY.test(view)?view:undefined;
 const takenAgain=async(k:string)=>{
  const again=await db.prepare(TAKEN_AGAIN_SQL).bind(minute,minute,now,org,day,allowance.perDay,minute,allowance.perMinute,k).first<{used:number;minute_used:number}>();
  return again?{day,used:Number(again.used),minuteUsed:Number(again.minute_used),free:true as const}:null;
 };
 if(key){
  try{
   const again=await takenAgain(key);
   if(again)return again;
  }catch(e){
   // Until migration 0015 every request counts, as before it. A missing counter is said by the count below.
   if(missingViews(e)){waitingFor0015(log);key=undefined}
   else if(!missingCounter(e)){log('Frame counter failed: '+errorName(e));throw new FrameLimitError(COUNTER_DOWN,503,'counter')}
  }
 }
 let row:{used:number;minute_used:number}|null;
 try{row=await db.prepare(COUNT_FRAME_SQL).bind(org,day,minute,now,allowance.perDay,allowance.perDay,allowance.perMinute).first<{used:number;minute_used:number}>()}
 catch(e){
  // Until the owner runs migration 0014 the views are not counted (said in the log, once per instance); any other failure refuses.
  if(missingCounter(e)){if(!warned.counter){warned.counter=true;log('Frame limits wait for migration 0014: views from the configurator are not counted yet.')}return {day,uncounted:true}}
  log('Frame counter failed: '+errorName(e));
  throw new FrameLimitError(COUNTER_DOWN,503,'counter');
 }
 if(row)return {day,used:Number(row.used),minuteUsed:Number(row.minute_used),...key?{view:key}:{}};
 // Refused: say which limit. A view recorded since this request first looked (another request
 // for the same view, kept meanwhile) is free: taken again once. A view already taken today is
 // stopped by the minute only; otherwise the day wins when both are reached.
 // Not readable: the day's sentence (the limit was reached either way), and the failure in the log.
 const readFailed=(e:unknown)=>{log('Frame counter read failed: '+errorName(e));return null};
 if(key&&await db.prepare(READ_VIEW_SQL).bind(org,day,key).first().catch(readFailed)){
  const again=await takenAgain(key).catch(readFailed);
  if(again)return again;
  throw new FrameLimitError(minuteMessage(allowance.perMinute),429,'minute');
 }
 const seen=await db.prepare(READ_COUNT_SQL).bind(org,day).first<{used:number;minute:number;minute_used:number}>().catch(readFailed);
 if(!seen||Number(seen.used)>=allowance.perDay)throw new FrameLimitError(dailyMessage(allowance.perDay),429,'day');
 throw new FrameLimitError(minuteMessage(allowance.perMinute),429,'minute');
}
/** Gives a view back to the day when the configurator didn't send it (or it couldn't be kept). A free view has nothing to give back. Never throws: a failure is logged. */
export async function giveBack(db:Db,org:string,counted:Counted,log=(m:string)=>console.error(m)){
 if('uncounted' in counted||counted.free)return;
 try{await db.prepare(GIVE_BACK_SQL).bind(org,counted.day).run()}
 catch(e){log('Frame counter give-back failed: '+errorName(e))}
}
/** Records a new view once the configurator sent it and the Studio kept it: the same view again today is then free.
 *  When another request kept the same view first, this one's count goes back (the view is counted once).
 *  Never throws: on a failure the view stays counted and isn't recorded (taking it again counts again), and the log says so. */
export async function keptView(db:Db,org:string,counted:Counted,{now=Date.now(),log=(m:string)=>console.error(m)}:{now?:number;log?:(message:string)=>void}={}){
 if('uncounted' in counted||counted.free||!counted.view)return;
 let row:unknown;
 try{row=await db.prepare(KEEP_VIEW_SQL).bind(org,counted.day,counted.view,now).first()}
 catch(e){if(missingViews(e))waitingFor0015(log);else log('Frame view record failed: '+errorName(e));return}
 if(!row)await giveBack(db,org,counted,log);
}
