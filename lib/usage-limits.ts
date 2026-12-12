// How much a client company may upload and generate, beyond its credits (owner, 2026-12-12:
// Nmesis pays the AI providers and the storage; a client subscribes to a Nmesis plan and gets
// limits from that plan). Credits cap what a month costs; these cap how fast and how much a
// day, so one runaway script or a shared login can't empty a month in an hour or fill storage.
//
// The config: change the numbers here, nowhere else.
//   - generation: every paid action that makes a picture, a film or an upscale (one credit
//     hold each, lib/credits/charge.ts). Quick text help (creative directions, smart prompts,
//     image and reference checks, story plans) is not counted: its credits already cover it.
//   - upload: every file a person brings in (the signed upload ticket, app/api/uploads; the
//     small multipart path in lib/portable/uploads.ts; a photo-library import). The full
//     resolution original sent with an upload counts its bytes, not a second file. Editor
//     saves and a mask edit's own pictures are not uploads (a save is the person's work; a
//     mask edit is a generation).
//   - per minute: a fixed number per company, whoever starts them;
//   - per day (UTC): the plan's own whole number when it has one (the admin's Plans page or a
//     company override, keys below), otherwise the defaults by plan; uploads also have bytes
//     a day.
//   - Nmesis's own workspace (kind `internal`) is counted (for the record) but never refused.
//     Staff working inside a client's Studio count against that client.
//
// The counter is one row per company, day and kind (studio.usage_counts, migration 0016),
// written by one atomic upsert in the request itself, exactly as the frame counter
// (lib/frame-limits.ts): it adds only while every limit allows it, so two requests at once
// can never both take the last one. A generation the credits then refuse is given back.
// Before migration 0016 runs nothing is counted (said once in the log); any other failure of
// the counter refuses with a plain sentence.
//
// Pure apart from the database handle the caller passes; no environment.

import type {Entitlements} from './accounts/plan.ts';

export type UsageKind='generation'|'upload';
type PerPlan=Record<string,number>;
export const USAGE_LIMITS={
 generation:{perMinute:20,perDay:{starter:100,growth:300,enterprise:1000} as PerPlan},
 upload:{perMinute:60,perDay:{starter:300,growth:1000,enterprise:3000} as PerPlan,mbPerDay:{starter:2000,growth:10000,enterprise:30000} as PerPlan},
 /** A plan the table doesn't name (a custom one) gets the smallest allowance. */
 unknownPlan:'starter',
} as const;
/** The plan entitlements that override a default. Both spellings are read; the dotted one, like every other `studio.*` key, wins. */
export const USAGE_KEYS={
 generation:['studio.generations_per_day','studio_generations_per_day'],
 upload:['studio.uploads_per_day','studio_uploads_per_day'],
 uploadMb:['studio.upload_mb_per_day','studio_upload_mb_per_day'],
} as const;
/** Bound for "no limit" (32-bit counts; bytes stay below 2^53). */
const NONE=2_147_483_647,NO_BYTES=Number.MAX_SAFE_INTEGER;
const MB=1_000_000;

type PlanOf=Pick<Entitlements,'planId'|'planName'|'features'>;
function planValue(e:PlanOf|undefined,keys:readonly string[],table:PerPlan):number{
 const features=e?.features||{};
 for(const key of keys){
  const v=features[key];
  if(typeof v==='number'&&Number.isInteger(v)&&v>=0)return v;
 }
 const plan=[e?.planId,e?.planName].map(x=>(x||'').trim().toLowerCase()).find(x=>x in table);
 return table[plan||USAGE_LIMITS.unknownPlan];
}
/** The day's generations from the plan: its own whole number when it has one, else the default for its plan. */
export const generationsPerDay=(e:PlanOf|undefined)=>Math.min(planValue(e,USAGE_KEYS.generation,USAGE_LIMITS.generation.perDay),NONE);
/** The day's uploaded files from the plan. */
export const uploadsPerDay=(e:PlanOf|undefined)=>Math.min(planValue(e,USAGE_KEYS.upload,USAGE_LIMITS.upload.perDay),NONE);
/** The day's uploaded bytes from the plan (configured in MB). */
export const uploadBytesPerDay=(e:PlanOf|undefined)=>Math.min(planValue(e,USAGE_KEYS.uploadMb,USAGE_LIMITS.upload.mbPerDay)*MB,NO_BYTES);

export type UsageAllowance={exempt:boolean;perDay:number;perMinute:number;bytesPerDay:number};
/** The limits for the company the request works in (the org of the request, never the person). */
export function usageAllowance(ctx:{org:{kind:string};entitlements?:PlanOf},kind:UsageKind):UsageAllowance{
 if(ctx.org.kind==='internal')return {exempt:true,perDay:NONE,perMinute:NONE,bytesPerDay:NO_BYTES};
 if(kind==='generation')return {exempt:false,perDay:generationsPerDay(ctx.entitlements),perMinute:USAGE_LIMITS.generation.perMinute,bytesPerDay:NO_BYTES};
 return {exempt:false,perDay:uploadsPerDay(ctx.entitlements),perMinute:USAGE_LIMITS.upload.perMinute,bytesPerDay:uploadBytesPerDay(ctx.entitlements)};
}

const count=(n:number)=>n.toLocaleString('en-GB');
const plural=(n:number,one:string,many:string)=>`${count(n)} ${n===1?one:many}`;
/** Bytes in plain words: whole GB from 1 GB, else whole MB. */
export const sizeWords=(bytes:number)=>bytes>=1000*MB?count(Math.floor(bytes/(1000*MB)))+' GB':count(Math.max(0,Math.floor(bytes/MB)))+' MB';
export const generationDayMessage=(perDay:number)=>`Your company has used today’s ${plural(perDay,'generation','generations')}. More tomorrow, or ask Nmesis to raise it. Nothing was charged.`;
export const generationMinuteMessage=(perMinute:number)=>`Your company has started ${plural(perMinute,'generation','generations')} in the last minute. Try again in a minute. Nothing was charged.`;
export const uploadDayMessage=(perDay:number)=>`Your company has uploaded today’s ${plural(perDay,'file','files')}. More tomorrow, or ask Nmesis to raise it.`;
export const uploadBytesMessage=(bytesPerDay:number)=>`This file would take your company past today’s ${sizeWords(bytesPerDay)} of uploads. More tomorrow, or ask Nmesis to raise it.`;
export const uploadMinuteMessage=(perMinute:number)=>`Your company has uploaded ${plural(perMinute,'file','files')} in the last minute. Try again in a minute.`;
export const COUNTER_DOWN:Record<UsageKind,string>={
 generation:'The Studio couldn’t check today’s generations. Try again in a moment. Nothing was charged.',
 upload:'The Studio couldn’t check today’s uploads. Try again in a moment.',
};

/** The counter's day (UTC) and minute (since the epoch) for a time. */
export const usageDay=(now:number)=>new Date(now).toISOString().slice(0,10);
export const usageMinute=(now:number)=>Math.floor(now/60_000);

// Adds `files` (1, or 0 for an original's bytes) and `bytes` for the company only while the
// day's files, the day's bytes and the minute all have room. A new minute starts its count
// again; a new day is a new row. No row comes back when a limit is reached, and nothing is
// written then. An allowance of 0 writes nothing (the insert itself is guarded).
export const COUNT_USAGE_SQL=`INSERT INTO usage_counts(org_id,day,kind,used,bytes,minute,minute_used,updated_at) SELECT CAST(? AS TEXT),CAST(? AS TEXT),CAST(? AS TEXT),CAST(? AS INTEGER),CAST(? AS BIGINT),CAST(? AS BIGINT),CAST(? AS INTEGER),CAST(? AS BIGINT) WHERE CAST(? AS INTEGER)>0 AND CAST(? AS INTEGER)<=CAST(? AS INTEGER) AND CAST(? AS BIGINT)<=CAST(? AS BIGINT)
 ON CONFLICT(environment,org_id,day,kind) DO UPDATE SET
  used=usage_counts.used+excluded.used,
  bytes=usage_counts.bytes+excluded.bytes,
  minute_used=CASE WHEN usage_counts.minute=excluded.minute THEN usage_counts.minute_used+excluded.minute_used ELSE excluded.minute_used END,
  minute=excluded.minute,
  updated_at=excluded.updated_at
 WHERE usage_counts.used+excluded.used<=CAST(? AS INTEGER) AND usage_counts.bytes+excluded.bytes<=CAST(? AS BIGINT)
  AND (usage_counts.minute<>excluded.minute OR usage_counts.minute_used+excluded.minute_used<=CAST(? AS INTEGER))
 RETURNING used,bytes,minute_used`;
export const READ_USAGE_SQL='SELECT used,bytes,minute,minute_used FROM usage_counts WHERE org_id=? AND day=? AND kind=?';
export const GIVE_BACK_USAGE_SQL='UPDATE usage_counts SET used=CASE WHEN used>=CAST(? AS INTEGER) THEN used-CAST(? AS INTEGER) ELSE 0 END,bytes=CASE WHEN bytes>=CAST(? AS BIGINT) THEN bytes-CAST(? AS BIGINT) ELSE 0 END WHERE org_id=? AND day=? AND kind=?';

type Db={prepare(sql:string):{bind(...v:unknown[]):{first<T=Record<string,unknown>>():Promise<T|null>;run():Promise<unknown>}}};
export class UsageLimitError extends Error{
 status:number;kind:UsageKind;limit:'day'|'bytes'|'minute'|'counter';
 constructor(message:string,status:number,kind:UsageKind,limit:'day'|'bytes'|'minute'|'counter'){super(message);this.name='UsageLimitError';this.status=status;this.kind=kind;this.limit=limit}
}
// Before migration 0016: Postgres 42P01 'relation "usage_counts" does not exist', SQLite 'no such table: usage_counts'.
export const missingUsage=(e:unknown)=>{const m=e instanceof Error?e.message:String(e);return /usage_counts/i.test(m)&&/does not exist|no such table/i.test(m)};
const errorName=(e:unknown)=>e instanceof Error?e.name:'UnknownError';
let warned=false;
/** Clears the once-per-instance log note (tests). */
export const resetUsageWarning=()=>{warned=false};

/** One request's place in the count, to give back if the work never started. */
export type UsageCounted={kind:UsageKind;day:string;files:number;bytes:number;used:number;minuteUsed:number}|{kind:UsageKind;day:string;uncounted:true};
/** Counts one generation or upload for the company, or throws UsageLimitError (429 with the sentence the person sees). */
export async function countUsage(db:Db,org:string,kind:UsageKind,allowance:UsageAllowance,{files=1,bytes=0,now=Date.now(),log=(m:string)=>console.error(m)}:{files?:0|1;bytes?:number;now?:number;log?:(message:string)=>void}={}):Promise<UsageCounted>{
 const day=usageDay(now),minute=usageMinute(now),size=Number.isSafeInteger(bytes)&&bytes>0?bytes:0;
 if(allowance.perDay<1)throw new UsageLimitError(kind==='generation'?generationDayMessage(allowance.perDay):uploadDayMessage(allowance.perDay),429,kind,'day');
 if(size>allowance.bytesPerDay)throw new UsageLimitError(uploadBytesMessage(allowance.bytesPerDay),429,kind,'bytes');
 let row:{used:number;bytes:number;minute_used:number}|null;
 try{row=await db.prepare(COUNT_USAGE_SQL).bind(org,day,kind,files,size,minute,files,now,allowance.perDay,files,allowance.perDay,size,allowance.bytesPerDay,allowance.perDay,allowance.bytesPerDay,allowance.perMinute).first<{used:number;bytes:number;minute_used:number}>()}
 catch(e){
  // Until the owner runs migration 0016 nothing is counted (said in the log, once per instance); any other failure refuses.
  if(missingUsage(e)){if(!warned){warned=true;log('Upload and generation limits wait for migration 0016: nothing is counted yet.')}return {kind,day,uncounted:true}}
  log('Usage counter failed: '+errorName(e));
  throw new UsageLimitError(COUNTER_DOWN[kind],503,kind,'counter');
 }
 if(row)return {kind,day,files,bytes:size,used:Number(row.used),minuteUsed:Number(row.minute_used)};
 // Refused: say which limit. Not readable: the day's sentence (a limit was reached either way), and the failure in the log.
 const seen=await db.prepare(READ_USAGE_SQL).bind(org,day,kind).first<{used:number;bytes:number;minute:number;minute_used:number}>().catch(e=>{log('Usage counter read failed: '+errorName(e));return null});
 const dayFull=!seen||Number(seen.used)+files>allowance.perDay;
 if(dayFull)throw new UsageLimitError(kind==='generation'?generationDayMessage(allowance.perDay):uploadDayMessage(allowance.perDay),429,kind,'day');
 if(Number(seen.bytes)+size>allowance.bytesPerDay)throw new UsageLimitError(uploadBytesMessage(allowance.bytesPerDay),429,kind,'bytes');
 throw new UsageLimitError(kind==='generation'?generationMinuteMessage(allowance.perMinute):uploadMinuteMessage(allowance.perMinute),429,kind,'minute');
}
/** Gives a count back to the day when the work never started (the credits refused it). The minute keeps it. Never throws: a failure is logged. */
export async function giveBackUsage(db:Db,org:string,counted:UsageCounted,log=(m:string)=>console.error(m)){
 if('uncounted' in counted)return;
 try{await db.prepare(GIVE_BACK_USAGE_SQL).bind(counted.files,counted.files,counted.bytes,counted.bytes,org,counted.day,counted.kind).run()}
 catch(e){log('Usage counter give-back failed: '+errorName(e))}
}

// Which upload targets (lib/portable/uploads.ts uploadTarget) are a file the person brings in.
// The full-resolution original sent after an upload counts its bytes only (files 0). Editor
// saves (/api/edits) and a mask edit's own pictures (/api/area-edits, counted as a generation)
// are not uploads.
export function uploadCount(target:string):{files:0|1}|null{
 if(/^\/api\/assets\/[a-z0-9-]{8,80}\/original$/.test(target))return {files:0};
 if(['/api/assets','/api/swap-source','/api/upscale-import','/api/brand-kit/logos','/api/brand-fonts'].includes(target)||/^\/api\/storyboards\/[a-z0-9-]{8,80}\/video$/.test(target))return {files:1};
 return null;
}
type UploadCtx={DB?:Db;org:string;account:{org:{kind:string};entitlements?:PlanOf}};
/** Counts one upload (or an original's bytes) for the request's company. Throws UsageLimitError; a target that isn't an upload is not counted. */
export async function countUpload(ctx:UploadCtx,target:string,bytes:number,{now=Date.now(),log=(m:string)=>console.error(m)}:{now?:number;log?:(message:string)=>void}={}):Promise<UsageCounted|null>{
 const what=uploadCount(target);
 if(!what||!ctx.DB)return null;
 try{return await countUsage(ctx.DB,ctx.org,'upload',usageAllowance({org:ctx.account.org,entitlements:ctx.account.entitlements},'upload'),{files:what.files,bytes,now,log})}
 catch(e){if(e instanceof UsageLimitError&&e.status===429)console.warn('Upload limit reached',JSON.stringify({org:ctx.org,limit:e.limit}));throw e}
}
