import {AsyncLocalStorage} from 'node:async_hooks';
import {sendMail} from './credits/alerts';
import {getDatabase} from './portable/database';
// Error tracking and alerts for the Studio's server, with no third-party SDK
// (docs/error-alerts.md). Every report of a problem:
//  1. logs one line, at once, that starts "[studio-alert] <group>": the group id is
//     the same for every repeat of the same problem, so Vercel's Logs search (or a
//     log alert or drain) finds each time it happened;
//  2. emails Nmesis (NMESIS_ALERT_EMAIL, through the credit emails' sender) at most
//     once per group per 30 minutes and 20 times an hour per server instance, with
//     how often it happened since the last email for that group;
//  3. on Production, puts it in the bell in the Nmesis admin's top bar (a row in
//     the admin's ops.alerts) at most once per group per hour, across every server
//     instance (the row's dedupe key is the group and the hour);
//  4. when SENTRY_DSN is set, sends the event to Sentry too, grouped there by the
//     same id.
// What is reported: an answer of 500 or more from an API route (fail() and the
// few routes with their own catch), an error Next.js caught itself
// (instrumentation.ts onRequestError) and a credit settlement that could not be
// written (lib/credits/charge.ts). A report never throws and never holds up the
// answer. Messages are cleaned first: no email addresses, keys, tokens or links.
export type ProblemKind='server-error'|'request-error'|'credit-settlement';
export type Problem={kind:ProblemKind;where?:string;status?:number;error?:unknown;message?:string;org?:string;extra?:Record<string,string|number|boolean|null|undefined>};
export type Reported={group:string;line:string;mailed:boolean;bell:boolean;sentry:boolean};

const MAIL_EVERY=30*60_000,MAILS_PER_HOUR=20,BELL_EVERY=60*60_000,BELLS_PER_HOUR=30,SENTRY_PER_MINUTE=30,MAX_GROUPS=500;
const TITLES:Record<ProblemKind,string>={'server-error':'Server error','request-error':'Unhandled server error','credit-settlement':'A credit charge was not written'};
const MEANING:Record<ProblemKind,string>={
 'server-error':'A person in the Studio got an error answer from the server.',
 'request-error':'The server stopped on an error the Studio did not catch, so the person got an error page or answer.',
 'credit-settlement':'An action went through, but its credits could not be written to the usage ledger. The hold stays reserved until it expires and the action is missing from the ledger: check the database, then record the usage by hand if needed.',
};

// ── The request a report belongs to ──────────────────────────────────────────
// Opened synchronously at the start of context() (lib/studio-server.ts), like the
// provider scope, so the route's catch (fail()) sees the same note.
type RequestNote={route:string;org?:string};
const requests=new AsyncLocalStorage<RequestNote>();
// Ids, tokens and numbers in a path become ":id": the route groups, and no
// link token reaches a log or an email.
export function routeOf(method:string,pathname:string){
 const path=pathname.split('/').map(s=>!s?s:/^[0-9a-f-]{8,}$/i.test(s)||/\d{3,}/.test(s)||s.length>32||!/^[\w.-]+$/.test(s)?':id':s).join('/');
 return (method.toUpperCase()+' '+path).slice(0,160);
}
export function noteRequest(request:Request):RequestNote{
 let route='unknown route';try{route=routeOf(request.method,new URL(request.url).pathname)}catch{/* a malformed address keeps the placeholder */}
 const note={route};requests.enterWith(note);return note;
}

// ── Cleaning and grouping ────────────────────────────────────────────────────
export function scrub(text:string,max=300){
 return text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,'[email]').replace(/\b(?:sk|pk|rk)[-_][\w-]{6,}/gi,'[redacted]').replace(/Bearer\s+\S+/gi,'Bearer [redacted]')
  .replace(/(?:https?|postgres(?:ql)?|s3):\/\/\S+/gi,'[link]').replace(/[A-Za-z0-9_+=-]{40,}/g,'[redacted]').replace(/\s+/g,' ').trim().slice(0,max);
}
// The same problem with other ids, numbers or quoted values is the same group.
const shape=(text:string)=>text.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi,'<id>').replace(/\d+/g,'#').replace(/(["'`]).*?\1/g,'<v>').slice(0,200);
function hash(text:string){let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}
type Frame={function:string;filename:string;lineno?:number;colno?:number};
// "at fn (file:1:2)" or "at file:1:2", newest first, at most eight; paths are
// cut to the part after the app's own folder.
export function framesOf(stack:unknown):Frame[]{
 if(typeof stack!=='string')return [];
 const out:Frame[]=[];
 for(const line of stack.split('\n').slice(1)){
  const m=/^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);if(!m)continue;
  const file=m[2].replace(/^.*?(?=\.next\/|node_modules\/|app\/|lib\/)/,'').replace(/^file:\/\//,'');
  out.push({function:scrub(m[1]||'?',80),filename:scrub(file,160),lineno:Number(m[3]),colno:Number(m[4])});
  if(out.length>=8)break;
 }
 return out;
}
function described(problem:Problem){
 const e=problem.error,name=e instanceof Error?e.name||'Error':e===undefined?'':typeof e;
 const message=scrub(problem.message??(e instanceof Error?e.message:e===undefined?'':String(e)));
 const digest=e&&typeof e==='object'&&'digest' in e&&typeof (e as {digest:unknown}).digest==='string'?scrub((e as {digest:string}).digest,40):undefined;
 return {name,message,digest,frames:e instanceof Error?framesOf(e.stack):[]};
}
const environment=()=>{const v=(process.env.VERCEL_ENV||'').trim();return v==='production'?'Production':v==='preview'?'Preview':v==='development'?'Development':'Local'};

// ── Delivery ─────────────────────────────────────────────────────────────────
type Group={count:number;first:number;lastMail:number;lastBell:number};
const groups=new Map<string,Group>();
let mails:number[]=[],bells:number[]=[],sentryTimes:number[]=[];
type Transport=(url:string,init:RequestInit)=>Promise<{ok:boolean;status:number}>;
let sentryTransport:Transport|null=null;
// Tests replace Sentry's transport and clear the counters.
export function setSentryTransport(t:Transport|null){sentryTransport=t}
export function resetErrorAlertsForTests(){groups.clear();mails=[];bells=[];sentryTimes=[]}

// https://<key>@<host>[/<path>]/<project> → its envelope address and public key.
export function sentryTarget(dsn=process.env.SENTRY_DSN):{url:string;key:string}|null{
 const text=(dsn||'').trim();if(!text)return null;
 let u:URL;try{u=new URL(text)}catch{return null}
 const parts=u.pathname.split('/').filter(Boolean),project=parts.pop();
 if(u.protocol!=='https:'||!/^[0-9a-f]{16,64}$/i.test(u.username)||u.password||!project||!/^\d+$/.test(project))return null;
 return {url:`https://${u.host}${parts.length?'/'+parts.join('/'):''}/api/${project}/envelope/`,key:u.username};
}
async function toSentry(group:string,problem:Problem,d:ReturnType<typeof described>,where:string,now:number):Promise<boolean>{
 const target=sentryTarget();if(!target)return false;
 sentryTimes=sentryTimes.filter(t=>now-t<60_000);if(sentryTimes.length>=SENTRY_PER_MINUTE)return false;sentryTimes.push(now);
 const eventId=crypto.randomUUID().replace(/-/g,'');
 const event={event_id:eventId,timestamp:now/1000,platform:'node',level:'error',logger:'studio-alert',environment:environment().toLowerCase(),
  release:(process.env.VERCEL_GIT_COMMIT_SHA||'').slice(0,40)||undefined,fingerprint:[group],transaction:where,
  tags:{kind:problem.kind,route:where,status:problem.status!==undefined?String(problem.status):undefined,company:problem.org},
  extra:{...problem.extra,digest:d.digest},
  exception:{values:[{type:d.name||TITLES[problem.kind],value:d.message||TITLES[problem.kind],stacktrace:d.frames.length?{frames:[...d.frames].reverse()}:undefined}]}};
 const body=JSON.stringify({event_id:eventId,sent_at:new Date(now).toISOString()})+'\n'+JSON.stringify({type:'event'})+'\n'+JSON.stringify(event)+'\n';
 const send:Transport=sentryTransport??((url,init)=>fetch(url,init));
 try{
  const r=await send(target.url,{method:'POST',headers:{'Content-Type':'application/x-sentry-envelope','X-Sentry-Auth':`Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=nmesis-studio/1.0`},body,signal:AbortSignal.timeout(5_000),redirect:'manual'});
  if(!r.ok)console.warn('Error report not accepted by Sentry',JSON.stringify({group,status:r.status}));
  return r.ok;
 }catch(e){console.warn('Error report not sent to Sentry',JSON.stringify({group,reason:e instanceof Error?e.name:'unknown'}));return false}
}

// ── The admin's bell ─────────────────────────────────────────────────────────
// The admin reads ops.alerts for the bell in its top bar (title, body, level).
// The Studio may only add rows of its own two kinds: docs/supabase-setup.sql,
// section 8, lets studio_app insert those and nothing else, and read nothing.
// Production only: Preview shares the database, and its errors are not the
// owner's to see in the admin. ON CONFLICT DO NOTHING: another instance already
// wrote this group's row for this hour.
export const BELL_KINDS:Record<ProblemKind,'studio_error'|'studio_credit'>={'server-error':'studio_error','request-error':'studio_error','credit-settlement':'studio_credit'};
export const BELL_SQL='INSERT INTO ops.alerts (at, kind, level, title, body, detail, dedupe_key, digest) VALUES (CAST(? AS TIMESTAMPTZ), ?, ?, ?, ?, CAST(? AS JSONB), ?, false) ON CONFLICT DO NOTHING';
export type BellRow={at:string;kind:'studio_error'|'studio_credit';level:'bad';title:string;body:string;detail:Record<string,unknown>;dedupeKey:string};
type BellWriter=(row:BellRow)=>Promise<boolean>;
let bellWriter:BellWriter|null=null;
// Tests replace the writer.
export function setBellWriter(w:BellWriter|null){bellWriter=w}
const writeBell:BellWriter=async row=>{
 const db=getDatabase();if(!db)return false;
 await db.prepare(BELL_SQL).bind(row.at,row.kind,row.level,row.title,row.body,JSON.stringify(row.detail),row.dedupeKey).run();
 return true;
};
async function toBell(row:BellRow):Promise<boolean>{
 try{return await (bellWriter??writeBell)(row)}
 catch(e){console.warn('Error report not added to the admin bell',JSON.stringify({kind:row.kind,reason:e instanceof Error?scrub(e.message,120):'unknown'}));return false}
}

// Logs at once, then emails, adds to the admin's bell and forwards. Never throws.
export async function reportProblem(problem:Problem,now=Date.now()):Promise<Reported>{
 try{
  const note=requests.getStore(),where=scrub(problem.where||note?.route||'server',160),org=problem.org||note?.org;
  const d=described({...problem,org});
  const top=d.frames[0]?.filename.replace(/:\d+/g,'')||'';
  const group=hash([problem.kind,where,d.name,shape(d.message),d.message?'':top].join('|'));
  const seen=groups.get(group)??{count:0,first:now,lastMail:0,lastBell:0};
  if(!seen.count)seen.first=now;seen.count++;
  if(!groups.has(group)&&groups.size>=MAX_GROUPS)groups.clear();
  groups.set(group,seen);
  const extra=Object.fromEntries(Object.entries(problem.extra||{}).filter(([,v])=>v!==undefined&&v!==null).map(([k,v])=>[k,typeof v==='string'?scrub(v,120):v]));
  const fields={kind:problem.kind,where,status:problem.status,error:d.name||undefined,message:d.message||undefined,digest:d.digest,company:org,environment:environment(),...extra};
  const line='[studio-alert] '+group+' '+JSON.stringify(fields);
  console.error(line);
  let mailed=false;
  mails=mails.filter(t=>now-t<3_600_000);
  if(now-seen.lastMail>=MAIL_EVERY&&mails.length<MAILS_PER_HOUR){
   const to=(process.env.NMESIS_ALERT_EMAIL||'').split(',').map(s=>s.trim()).filter(Boolean);
   const times=seen.count===1?'Once':`${seen.count} times`,since=new Date(seen.first).toISOString();
   seen.lastMail=now;seen.count=0;mails.push(now);
   const facts=[
    `Where: ${where}${problem.status?` (answer ${problem.status})`:''}`,
    org?`Company: ${org}`:'',
    d.name||d.message?`Error: ${[d.name,d.message].filter(Boolean).join(': ')}`:'',
    d.digest?`Digest: ${d.digest}`:'',
    ...Object.entries(extra).map(([k,v])=>`${k}: ${v}`),
    `Seen: ${times} on this server since ${since}.`,
   ].filter(Boolean).join('\n');
   mailed=await sendMail({to,subject:`Studio ${environment()}: ${TITLES[problem.kind]}${problem.status?` (${problem.status})`:''} at ${where}`.slice(0,180),
    text:[MEANING[problem.kind],facts,`Group ${group}. In Vercel, open the project's Logs and search for "[studio-alert] ${group}" to see every time it happened. You get at most one email for this group every 30 minutes.`].join('\n\n')},'studio-alert-'+problem.kind);
  }
  let bell=false;
  bells=bells.filter(t=>now-t<3_600_000);
  if(environment()==='Production'&&now-seen.lastBell>=BELL_EVERY&&bells.length<BELLS_PER_HOUR){
   seen.lastBell=now;bells.push(now);
   const detail=Object.fromEntries(Object.entries({source:'studio',group,kind:problem.kind,where,status:problem.status,error:d.name||undefined,message:d.message||undefined,digest:d.digest,company:org,...extra}).filter(([,v])=>v!==undefined&&v!==''));
   bell=await toBell({at:new Date(now).toISOString(),kind:BELL_KINDS[problem.kind],level:'bad',
    title:`Studio: ${TITLES[problem.kind]}${problem.status?` (${problem.status})`:''} at ${where}`.slice(0,300),
    body:[MEANING[problem.kind],d.name||d.message?`Error: ${[d.name,d.message].filter(Boolean).join(': ')}`:'',org?`Company: ${org}`:'',`Group ${group}: search "[studio-alert] ${group}" in the Studio's Vercel logs.`].filter(Boolean).join(' ').slice(0,2000),
    detail,dedupeKey:`studio:${group}:${Math.floor(now/BELL_EVERY)}`});
  }
  const sentry=await toSentry(group,{...problem,org},d,where,now);
  return {group,line,mailed,bell,sentry};
 }catch(e){
  try{console.error('[studio-alert] report failed',e instanceof Error?e.name:'unknown')}catch{/* logging itself failed: nothing more to do */}
  return {group:'',line:'',mailed:false,bell:false,sentry:false};
 }
}

// For a route's catch: the line is logged now; the email and Sentry run after the
// answer, kept alive by the platform's waitUntil where there is one.
type WaitUntil=(p:Promise<unknown>)=>void;
function platformWaitUntil():WaitUntil|undefined{
 for(const name of ['@next/request-context','@vercel/request-context']){
  const holder=(globalThis as Record<symbol,unknown>)[Symbol.for(name)] as {get?:()=>{waitUntil?:WaitUntil}|undefined}|undefined;
  try{const w=holder?.get?.()?.waitUntil;if(typeof w==='function')return w}catch{/* not inside a request: try the next one */}
 }
}
export function reportLater(problem:Problem){
 const task=reportProblem(problem);
 try{platformWaitUntil()?.(task)}catch{/* the report still runs; it is only not waited for */}
}
