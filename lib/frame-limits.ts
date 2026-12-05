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
// back when either limit is reached, and nothing is written then.
export const COUNT_FRAME_SQL=`INSERT INTO frame_counts(org_id,day,used,minute,minute_used,updated_at) VALUES(?,?,1,CAST(? AS BIGINT),1,CAST(? AS BIGINT))
 ON CONFLICT(environment,org_id,day) DO UPDATE SET
  used=frame_counts.used+1,
  minute_used=CASE WHEN frame_counts.minute=excluded.minute THEN frame_counts.minute_used+1 ELSE 1 END,
  minute=excluded.minute,
  updated_at=excluded.updated_at
 WHERE frame_counts.used<CAST(? AS INTEGER) AND (frame_counts.minute<>excluded.minute OR frame_counts.minute_used<CAST(? AS INTEGER))
 RETURNING used,minute_used`;
export const READ_COUNT_SQL='SELECT used,minute,minute_used FROM frame_counts WHERE org_id=? AND day=?';
export const GIVE_BACK_SQL='UPDATE frame_counts SET used=used-1 WHERE org_id=? AND day=? AND used>0';

type Db={prepare(sql:string):{bind(...v:unknown[]):{first<T=Record<string,unknown>>():Promise<T|null>;run():Promise<unknown>}}};
export class FrameLimitError extends Error{
 status:number;limit:'day'|'minute'|'counter';
 constructor(message:string,status:number,limit:'day'|'minute'|'counter'){super(message);this.name='FrameLimitError';this.status=status;this.limit=limit}
}
// Before migration 0014: Postgres 42P01 'relation "frame_counts" does not exist', SQLite 'no such table: frame_counts'.
export const missingCounter=(e:unknown)=>{const m=e instanceof Error?e.message:String(e);return /frame_counts/i.test(m)&&/does not exist|no such table/i.test(m)};
let warned=false;

export type Counted={day:string;used:number;minuteUsed:number}|{day:string;uncounted:true};
/** Counts one view for the company, or throws FrameLimitError (429 with the sentence the panel shows). */
export async function countFrame(db:Db,org:string,allowance:FrameAllowance,{now=Date.now(),log=(m:string)=>console.error(m)}:{now?:number;log?:(message:string)=>void}={}):Promise<Counted>{
 const day=frameDay(now),minute=frameMinute(now);
 if(allowance.perDay<1)throw new FrameLimitError(dailyMessage(allowance.perDay),429,'day');
 let row:{used:number;minute_used:number}|null;
 try{row=await db.prepare(COUNT_FRAME_SQL).bind(org,day,minute,now,allowance.perDay,allowance.perMinute).first<{used:number;minute_used:number}>()}
 catch(e){
  // Until the owner runs migration 0014 the views are not counted (said in the log, once per instance); any other failure refuses.
  if(missingCounter(e)){if(!warned){warned=true;log('Frame limits wait for migration 0014: views from the configurator are not counted yet.')}return {day,uncounted:true}}
  log('Frame counter failed: '+(e instanceof Error?e.name:'UnknownError'));
  throw new FrameLimitError(COUNTER_DOWN,503,'counter');
 }
 if(row)return {day,used:Number(row.used),minuteUsed:Number(row.minute_used)};
 // Refused: say which limit. The day wins when both are reached.
 // Not readable: the day's sentence (the limit was reached either way), and the failure in the log.
 const seen=await db.prepare(READ_COUNT_SQL).bind(org,day).first<{used:number;minute:number;minute_used:number}>().catch((e:unknown)=>{log('Frame counter read failed: '+(e instanceof Error?e.name:'UnknownError'));return null});
 if(!seen||Number(seen.used)>=allowance.perDay)throw new FrameLimitError(dailyMessage(allowance.perDay),429,'day');
 throw new FrameLimitError(minuteMessage(allowance.perMinute),429,'minute');
}
/** Gives a view back to the day when the configurator didn't send it (or it couldn't be kept). Never throws: a failure is logged. */
export async function giveBack(db:Db,org:string,counted:Counted,log=(m:string)=>console.error(m)){
 if('uncounted' in counted)return;
 try{await db.prepare(GIVE_BACK_SQL).bind(org,counted.day).run()}
 catch(e){log('Frame counter give-back failed: '+(e instanceof Error?e.name:'UnknownError'))}
}
