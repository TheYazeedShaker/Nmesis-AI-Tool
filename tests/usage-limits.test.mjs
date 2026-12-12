// Upload and generation limits per company (owner, 2026-12-12): the config, the allowance from the
// plan, the counter (one row per company, day and kind, one atomic upsert) on the in-memory SQLite
// stand-in built from the migrations, and where the Studio counts. tests/postgres.test.mjs runs the
// same statement on Postgres, with row level security and requests at once.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {USAGE_LIMITS,USAGE_KEYS,generationsPerDay,uploadsPerDay,uploadBytesPerDay,usageAllowance,countUsage,giveBackUsage,uploadCount,countUpload,UsageLimitError,COUNTER_DOWN,COUNT_USAGE_SQL,usageDay,usageMinute,generationDayMessage,generationMinuteMessage,uploadDayMessage,uploadBytesMessage,uploadMinuteMessage,sizeWords,resetUsageWarning} from '../lib/usage-limits.ts';
import {register} from 'node:module';
register('../scripts/verify/hooks.mjs',import.meta.url);
import {sqliteDatabase} from './support/state.mjs';

const plan=(planId,features={})=>({legacy:false,status:'active',planId,planName:planId?planId[0].toUpperCase()+planId.slice(1):null,endsOn:null,features:{'studio.enabled':true,...features}});
const NOON=Date.UTC(2026,11,12,12,0,5);
const migration=readFileSync(new URL('../supabase/migrations/0016_usage_counts.sql',import.meta.url),'utf8').replace(/--[^\n]*/g,'');
const rows=db=>db.raw.prepare('SELECT org_id,day,kind,used,bytes,minute,minute_used FROM usage_counts ORDER BY org_id,day,kind').all().map(r=>({...r}));
const read=(file)=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const MB=1_000_000;

test('the config: one place, per plan, and the numbers the report lists',()=>{
 assert.equal(USAGE_LIMITS.generation.perMinute,60);
 assert.deepEqual({...USAGE_LIMITS.generation.perDay},{starter:100,growth:300,enterprise:1000});
 assert.equal(USAGE_LIMITS.upload.perMinute,60);
 assert.deepEqual({...USAGE_LIMITS.upload.perDay},{starter:300,growth:1000,enterprise:3000});
 assert.deepEqual({...USAGE_LIMITS.upload.mbPerDay},{starter:2000,growth:10000,enterprise:30000});
 // No other source names the numbers.
 for(const file of ['lib/credits/charge.ts','app/api/uploads/route.ts','lib/portable/uploads.ts','app/api/references/import/route.ts','app/api/pinterest/route.ts'])assert.doesNotMatch(read(file),/(per(Day|Minute)|bytesPerDay|mbPerDay|_per_day['"]?)\s*[:=]\s*\d/,file);
});

test('the day’s allowance: the plan’s own value when it has one, else the default for its plan',()=>{
 assert.equal(generationsPerDay(plan('starter')),100);
 assert.equal(generationsPerDay(plan('growth')),300);
 assert.equal(generationsPerDay(plan('enterprise')),1000);
 assert.equal(uploadsPerDay(plan('growth')),1000);
 assert.equal(uploadBytesPerDay(plan('enterprise')),30000*MB);
 // The plan's entitlement wins, in either spelling (the dotted one first).
 assert.equal(generationsPerDay(plan('growth',{'studio.generations_per_day':5})),5);
 assert.equal(generationsPerDay(plan('growth',{'studio_generations_per_day':7})),7);
 assert.equal(generationsPerDay(plan('growth',{'studio.generations_per_day':3,'studio_generations_per_day':9})),3);
 assert.equal(uploadsPerDay(plan('growth',{'studio.uploads_per_day':12})),12);
 assert.equal(uploadBytesPerDay(plan('growth',{'studio.upload_mb_per_day':50})),50*MB);
 assert.deepEqual(USAGE_KEYS,{generation:['studio.generations_per_day','studio_generations_per_day'],upload:['studio.uploads_per_day','studio_uploads_per_day'],uploadMb:['studio.upload_mb_per_day','studio_upload_mb_per_day']});
 // Not a whole number: the default.
 for(const bad of [null,'300',-1,2.5,true,{}])assert.equal(generationsPerDay(plan('growth',{'studio.generations_per_day':bad})),300,JSON.stringify(bad));
 // A plan the table doesn't name gets the smallest allowance; the name is read as well as the id; none at all is the smallest.
 assert.equal(generationsPerDay(plan('custom-2027')),100);
 assert.equal(generationsPerDay({planId:'p-77',planName:'Enterprise',features:{}}),1000);
 assert.equal(generationsPerDay(undefined),100);
});

test('per company, not per person: a client is limited; Nmesis’s own workspace is not',()=>{
 assert.deepEqual(usageAllowance({org:{kind:'client'},entitlements:plan('growth')},'generation'),{exempt:false,perDay:300,perMinute:60,bytesPerDay:Number.MAX_SAFE_INTEGER});
 assert.deepEqual(usageAllowance({org:{kind:'client'},entitlements:plan('growth')},'upload'),{exempt:false,perDay:1000,perMinute:60,bytesPerDay:10000*MB});
 const own=usageAllowance({org:{kind:'internal'},entitlements:plan('starter',{'studio.generations_per_day':1})},'generation');
 assert.equal(own.exempt,true);assert.ok(own.perDay>1e9&&own.perMinute>1e9,'no limit in Nmesis’s own workspace, even with a value set');
});

test('the sentences: plain words, the number, what happens next',()=>{
 assert.equal(generationDayMessage(300),'Your company has used today’s 300 generations. More tomorrow, or ask Nmesis to raise it. Nothing was charged.');
 assert.equal(generationDayMessage(1000),'Your company has used today’s 1,000 generations. More tomorrow, or ask Nmesis to raise it. Nothing was charged.');
 assert.equal(generationDayMessage(1),'Your company has used today’s 1 generation. More tomorrow, or ask Nmesis to raise it. Nothing was charged.');
 assert.equal(generationMinuteMessage(20),'Your company has started 20 generations in the last minute. Try again in a minute. Nothing was charged.');
 assert.equal(uploadDayMessage(1000),'Your company has uploaded today’s 1,000 files. More tomorrow, or ask Nmesis to raise it.');
 assert.equal(uploadBytesMessage(10000*MB),'This file would take your company past today’s 10 GB of uploads. More tomorrow, or ask Nmesis to raise it.');
 assert.equal(uploadMinuteMessage(60),'Your company has uploaded 60 files in the last minute. Try again in a minute.');
 assert.equal(sizeWords(500*MB),'500 MB');assert.equal(sizeWords(2500*MB),'2 GB');
});

test('the day: the allowance is used up, the next one is refused with 429 and nothing is written; a new day starts again',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:3,perMinute:20,bytesPerDay:Number.MAX_SAFE_INTEGER};
 for(let i=1;i<=3;i++){const c=await countUsage(db,'org-a','generation',limit,{now:NOON+i*61_000});assert.equal(c.used,i)}
 await assert.rejects(countUsage(db,'org-a','generation',limit,{now:NOON+5*61_000}),e=>e instanceof UsageLimitError&&e.status===429&&e.limit==='day'&&e.message===generationDayMessage(3));
 assert.deepEqual(rows(db).map(r=>[r.kind,r.used]),[['generation',3]]);
 // Uploads are counted apart from generations.
 assert.equal((await countUsage(db,'org-a','upload',{...limit,bytesPerDay:100*MB},{bytes:MB,now:NOON+5*61_000})).used,1);
 const tomorrow=NOON+86_400_000;
 assert.equal((await countUsage(db,'org-a','generation',limit,{now:tomorrow})).used,1);
 assert.deepEqual(rows(db).map(r=>[r.day,r.kind,r.used]),[[usageDay(NOON),'generation',3],[usageDay(NOON),'upload',1],[usageDay(tomorrow),'generation',1]]);
 // An allowance of 0 refuses at once and writes nothing.
 await assert.rejects(countUsage(db,'org-z','generation',{...limit,perDay:0}),e=>e.status===429&&e.limit==='day');
 assert.equal(rows(db).filter(r=>r.org_id==='org-z').length,0);
});

test('the minute: the per-minute limit per company; the next waits for the next minute',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:1000,perMinute:20,bytesPerDay:Number.MAX_SAFE_INTEGER},start=Date.UTC(2026,11,12,9,30,0);
 for(let i=0;i<20;i++)await countUsage(db,'org-a','generation',limit,{now:start+i*1000});
 await assert.rejects(countUsage(db,'org-a','generation',limit,{now:start+59_999}),e=>e instanceof UsageLimitError&&e.status===429&&e.limit==='minute'&&e.message===generationMinuteMessage(20));
 assert.equal((await countUsage(db,'org-b','generation',limit,{now:start+59_999})).used,1,'another company has its own minute');
 const next=await countUsage(db,'org-a','generation',limit,{now:start+60_000});
 assert.deepEqual([next.used,next.minuteUsed],[21,1]);
 assert.equal(rows(db).find(r=>r.org_id==='org-a').minute,usageMinute(start+60_000));
});

test('uploads: bytes a day as well as files; an original adds bytes, not a file',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:5,perMinute:60,bytesPerDay:10*MB};
 assert.equal((await countUsage(db,'org-a','upload',limit,{bytes:4*MB,now:NOON})).used,1);
 const original=await countUsage(db,'org-a','upload',limit,{files:0,bytes:4*MB,now:NOON+1});
 assert.deepEqual([original.used,original.minuteUsed],[1,1],'the original is not a second file');
 assert.equal(rows(db)[0].bytes,8*MB);
 await assert.rejects(countUsage(db,'org-a','upload',limit,{bytes:3*MB,now:NOON+2}),e=>e.status===429&&e.limit==='bytes'&&e.message===uploadBytesMessage(10*MB));
 // One file larger than the whole day is refused before the database.
 await assert.rejects(countUsage(db,'org-b','upload',limit,{bytes:11*MB,now:NOON}),e=>e.limit==='bytes');
 assert.equal(rows(db).filter(r=>r.org_id==='org-b').length,0);
 assert.equal((await countUsage(db,'org-a','upload',limit,{bytes:2*MB,now:NOON+3})).used,2,'a smaller one still fits');
});

test('give back: a count the credits refused goes back to the day (never below zero); the minute keeps it',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:2,perMinute:20,bytesPerDay:Number.MAX_SAFE_INTEGER};
 await countUsage(db,'org-a','generation',limit,{now:NOON});
 const second=await countUsage(db,'org-a','generation',limit,{now:NOON+1});
 await giveBackUsage(db,'org-a',second);
 assert.deepEqual(rows(db).map(r=>[r.used,r.minute_used]),[[1,2]]);
 assert.equal((await countUsage(db,'org-a','generation',limit,{now:NOON+2})).used,2,'the day’s last one is there again');
 await giveBackUsage(db,'org-x',{kind:'generation',day:usageDay(NOON),files:1,bytes:0,used:1,minuteUsed:1});
 assert.equal(rows(db).filter(r=>r.org_id==='org-x').length,0);
 await giveBackUsage(db,'org-a',{kind:'generation',day:usageDay(NOON),uncounted:true});
});

test('a failing counter refuses (503, plain words); before migration 0016 nothing is counted, said once in the log',async()=>{
 const lines=[],log=m=>lines.push(m),limit={exempt:false,perDay:5,perMinute:20,bytesPerDay:Number.MAX_SAFE_INTEGER};
 const broken={prepare:()=>({bind:()=>({first:async()=>{throw new Error('connection reset')},run:async()=>undefined})})};
 await assert.rejects(countUsage(broken,'org-a','generation',limit,{log}),e=>e instanceof UsageLimitError&&e.status===503&&e.message===COUNTER_DOWN.generation);
 await assert.rejects(countUsage(broken,'org-a','upload',limit,{log}),e=>e.status===503&&e.message===COUNTER_DOWN.upload);
 assert.ok(lines.every(l=>!l.includes('connection reset')),'the driver’s words stay out of the log');
 resetUsageWarning();
 const missing={prepare:()=>({bind:()=>({first:async()=>{throw new Error('relation "usage_counts" does not exist')},run:async()=>undefined})})};
 const before=lines.length;
 for(let i=0;i<3;i++)assert.deepEqual(await countUsage(missing,'org-a','generation',limit,{log}),{kind:'generation',day:usageDay(Date.now()),uncounted:true});
 assert.deepEqual(lines.slice(before),['Upload and generation limits wait for migration 0016: nothing is counted yet.']);
});

test('which uploads count: files people bring in; an original counts its bytes; editor saves and mask edits do not',()=>{
 assert.deepEqual(uploadCount('/api/assets'),{files:1});
 assert.deepEqual(uploadCount('/api/assets/0123456789abcdef/original'),{files:0});
 for(const t of ['/api/swap-source','/api/upscale-import','/api/brand-kit/logos','/api/brand-fonts','/api/storyboards/0123456789abcdef/video'])assert.deepEqual(uploadCount(t),{files:1},t);
 for(const t of ['/api/edits','/api/area-edits','/api/visuals'])assert.equal(uploadCount(t),null,t);
});

test('countUpload: the request’s company and plan; Nmesis’s own workspace is counted but never refused',async()=>{
 const db=sqliteDatabase();
 const client={DB:db,org:'org-c',account:{org:{kind:'client'},entitlements:plan('starter',{'studio.uploads_per_day':1})}};
 assert.equal((await countUpload(client,'/api/assets',MB,{now:NOON})).used,1);
 await assert.rejects(countUpload(client,'/api/assets',MB,{now:NOON+1}),e=>e instanceof UsageLimitError&&e.limit==='day'&&e.message===uploadDayMessage(1));
 assert.equal(await countUpload(client,'/api/edits',MB,{now:NOON+2}),null,'an editor save is not an upload');
 const own={DB:db,org:'nmesis',account:{org:{kind:'internal'},entitlements:plan('starter',{'studio.uploads_per_day':1})}};
 for(let i=0;i<3;i++)await countUpload(own,'/api/assets',MB,{now:NOON+i});
 assert.equal(rows(db).find(r=>r.org_id==='nmesis').used,3);
});

test('where the Studio counts: every credit reservation of a generation, the upload ticket, the small multipart path and a photo import',()=>{
 const charge=read('lib/credits/charge.ts');
 // reserveCredits counts first, then reserves; a refused reservation gives the count back.
 assert.match(charge,/export async function reserveCredits\(ctx:Ctx,spend:Spend,now=Date\.now\(\)\):Promise<Hold>\{\n const counted=await countGeneration\(ctx,spend,now\);\n try\{return await reserveHold\(ctx,spend,now\)\}\n catch\(e\)\{if\(counted&&ctx\.DB\)await giveBackUsage\(ctx\.DB,ctx\.org,counted\);throw e\}/);
 assert.match(charge,/TEXT_COSTS=new Set<string>\(\['openai\.text','google\.text'\]\)/);
 assert.match(read('app/api/uploads/route.ts'),/await countUpload\(ctx,data\.target,data\.size\)[\s\S]*const ticket=/);
 assert.match(read('lib/portable/uploads.ts'),/await countUpload\(\{DB:ctx\.DB,org:ctx\.org,account:ctx\.account\},new URL\(request\.url\)\.pathname,size\)/);
 assert.match(read('app/api/references/import/route.ts'),/countUsage\(ctx\.DB,ctx\.org,'upload'[\s\S]*await store\.put\(/); assert.match(read('app/api/pinterest/route.ts'),/countUsage\(ctx\.DB,ctx\.org,'upload'[\s\S]*await store\.put\(/,'a picture from a link counts as an upload before it is kept');
});

test('generations, through the real credits: counted before the hold, refused with 429 and nothing held, text help free, a credit refusal given back',async()=>{
 const charge=await import('../lib/credits/charge.ts');
 const {clearPriceBookCache}=await import('../lib/credits/store.ts');
 clearPriceBookCache();
 const ORG='0000000a-0000-4000-8000-00000000000a',USER='00000000-0000-4000-8000-0000000000a2';
 const db=sqliteDatabase();db.ledger.allowance(ORG,25,'2026-12-01');db.ledger.person(ORG,USER,'creator','creator@example.test');
 const entitlements=plan('growth',{'studio.generations_per_day':2});
 const ctx={DB:db,org:ORG,userId:USER,role:'creator',entitlements,account:{org:{id:ORG,name:'Demo Co',kind:'client'},entitlements,viewingAs:false}};
 const image={tool:'studio.key_visuals',action:'Key visual',provider:'openai',own:false,cost:{micros:400_000}};
 const text={tool:'studio.key_visuals',action:'Creative directions',provider:'openai',own:false,cost:'openai.text'};
 const holds=()=>db.raw.prepare('SELECT status FROM credit_holds').all().length;
 const used=()=>db.raw.prepare("SELECT used FROM usage_counts WHERE kind='generation'").get()?.used;
 assert.equal(charge.isGeneration(text),false);assert.equal(charge.isGeneration({cost:'google.text'}),false);
 for(const cost of ['openai.image.1k','google.image.pro.2k','topaz.upscale.4k',{micros:1_000_000}])assert.equal(charge.isGeneration({cost}),true,JSON.stringify(cost));
 // Two pictures at 10 credits each: both held and counted.
 await charge.reserveCredits(ctx,image);await charge.reserveCredits(ctx,image);
 assert.equal(used(),2);assert.equal(holds(),2);
 // Text help is not a generation: still reserved, not counted.
 await charge.reserveCredits(ctx,text);
 assert.equal(used(),2);assert.equal(holds(),3);
 // The third picture: the day's sentence, 429, and no hold.
 await assert.rejects(charge.reserveCredits(ctx,image),e=>e.status===429&&e.message===generationDayMessage(2));
 assert.equal(holds(),3);
 // A new day with room for generations but not for credits: 402, and the count goes back.
 const tomorrow={...ctx};const later=Date.now()+86_400_000;
 await assert.rejects(charge.reserveCredits(tomorrow,{...image,cost:{micros:40_000_000}},later),e=>e.status===402);
 assert.equal(db.raw.prepare("SELECT used FROM usage_counts WHERE kind='generation' AND day=?").get(usageDay(later)).used,0,'given back');
 // Nmesis's own workspace: counted, never refused.
 const own={...ctx,org:'00000001-0000-4000-8000-000000000001',account:{...ctx.account,org:{id:'n',name:'Nmesis',kind:'internal'}}};
 for(let i=0;i<4;i++)await charge.reserveCredits(own,image);
});

test('migration 0016: idempotent, one row per company, day, kind and environment, forced row level security, members of the company only',()=>{
 assert.match(migration,/create table if not exists studio\.usage_counts \(/);
 assert.doesNotMatch(migration,/create table (?!if not exists)/i);assert.doesNotMatch(migration,/drop table/i);
 assert.match(migration,/environment text not null default 'production'/);assert.match(migration,/org_id text not null/);
 assert.match(migration,/primary key \(environment, org_id, day, kind\)/);
 assert.match(migration,/alter column environment set default studio\.request_env\(\)/);
 assert.match(migration,/enable row level security/);assert.match(migration,/force row level security/);
 const constraints=[...migration.matchAll(/add constraint (\w+)/g)].map(m=>m[1]);
 assert.deepEqual(constraints,['usage_counts_environment_ck','usage_counts_shape_ck']);
 for(const c of constraints)assert.match(migration,new RegExp(`if not exists \\(select 1 from pg_constraint where conname = '${c}'\\)`),c);
 assert.match(migration,/kind in \('generation', 'upload'\)/);
 assert.deepEqual([...migration.matchAll(/create policy (\w+) on studio\.usage_counts for (\w+)/g)].map(m=>[m[1],m[2]]),[['member_orgs','all']]);
 const using=/using \((.*)\)\s*with check \((.*)\);/s.exec(migration);assert.ok(using);
 for(const part of [using[1],using[2]]){assert.match(part,/environment = \(select studio\.request_env\(\)\)/);assert.match(part,/\(select studio\.request_is_staff\(\)\) or org_id = any \(coalesce\(\(select studio\.request_orgs\(\)\), '\{\}'::text\[\]\)\)/)}
 assert.match(migration,/revoke all on studio\.usage_counts from public/);assert.match(migration,/'anon', 'authenticated'/);
 // One upsert on exactly the key it conflicts on, never a read then a write.
 assert.match(COUNT_USAGE_SQL,/^INSERT INTO usage_counts\(org_id,day,kind,used,bytes,minute,minute_used,updated_at\)[\s\S]*ON CONFLICT\(environment,org_id,day,kind\) DO UPDATE[\s\S]*RETURNING used,bytes,minute_used$/);
 // Applied in order, and checked on Postgres with the other company records.
 const pg=read('tests/postgres.test.mjs');
 assert.match(pg,/'0015_frame_views\.sql','0016_usage_counts\.sql'\]/);
 assert.match(pg,/MARKS\.push\('usage_counts'\)/);
});
