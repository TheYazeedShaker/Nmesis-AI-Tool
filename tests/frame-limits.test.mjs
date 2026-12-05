// Frame limits per company (owner, 2026-12-03): the config, the allowance from the plan, and the
// counter itself (one row per company per day, one atomic upsert) on the in-memory SQLite stand-in
// built from the migrations. tests/postgres.test.mjs runs the same statement on Postgres, with row
// level security and requests at once; tests/frame-storage.test.mjs drives the real route.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {FRAME_LIMITS,FRAMES_PER_DAY_KEYS,framesPerDay,frameAllowance,countFrame,giveBack,dailyMessage,minuteMessage,frameDay,frameMinute,FrameLimitError,COUNTER_DOWN,COUNT_FRAME_SQL} from '../lib/frame-limits.ts';
import {sqliteDatabase} from './support/state.mjs';

const plan=(planId,features={})=>({legacy:false,status:'active',planId,planName:planId?planId[0].toUpperCase()+planId.slice(1):null,endsOn:null,features:{'studio.enabled':true,...features}});
const NOON=Date.UTC(2026,11,3,12,0,5);
const migration=readFileSync(new URL('../supabase/migrations/0014_frame_counts.sql',import.meta.url),'utf8').replace(/--[^\n]*/g,'');
const rows=db=>db.raw.prepare('SELECT org_id,day,used,minute,minute_used FROM frame_counts ORDER BY org_id,day').all().map(r=>({...r}));

test('the config is the owner’s numbers, in one place',()=>{
 assert.equal(FRAME_LIMITS.perMinute,60);
 assert.deepEqual({...FRAME_LIMITS.perDay},{starter:50,growth:200,enterprise:1000});
 // One config file: no other source names the numbers.
 for(const file of ['lib/frame-take.ts','app/api/frames/current/route.ts'])assert.doesNotMatch(readFileSync(new URL('../'+file,import.meta.url),'utf8'),/\b(50|200|1000|1_000)\b/,file);
});

test('the day’s allowance: the plan’s own value when it has one, else the default for its plan',()=>{
 assert.equal(framesPerDay(plan('starter')),50);
 assert.equal(framesPerDay(plan('growth')),200);
 assert.equal(framesPerDay(plan('enterprise')),1000);
 // The plan's entitlement wins, in either spelling (the dotted one, like every other key, first).
 assert.equal(framesPerDay(plan('growth',{'studio.frames_per_day':1})),1);
 assert.equal(framesPerDay(plan('growth',{'studio_frames_per_day':7})),7);
 assert.equal(framesPerDay(plan('growth',{'studio.frames_per_day':3,'studio_frames_per_day':9})),3);
 assert.deepEqual([...FRAMES_PER_DAY_KEYS],['studio.frames_per_day','studio_frames_per_day']);
 // Not a whole number of views: the default.
 for(const bad of [null,'200',-1,2.5,true,{}])assert.equal(framesPerDay(plan('growth',{'studio.frames_per_day':bad})),200,JSON.stringify(bad));
 // A plan the table doesn't name gets the smallest allowance; the name is read as well as the id.
 assert.equal(framesPerDay(plan('custom-2027')),50);
 assert.equal(framesPerDay({planId:'p-77',planName:'Growth',features:{}}),200);
});

test('per company, not per person: a client is limited; Nmesis’s own workspace is not',()=>{
 assert.deepEqual(frameAllowance({org:{kind:'client'},entitlements:plan('growth')}),{exempt:false,perDay:200,perMinute:60});
 const own=frameAllowance({org:{kind:'internal'},entitlements:{legacy:true,status:null,planId:null,planName:null,endsOn:null,features:{'studio.frames_per_day':1}}});
 assert.equal(own.exempt,true);assert.ok(own.perDay>1e9&&own.perMinute>1e9,'no limit for staff in their own workspace, even with a value set');
});

test('the sentences: plain words, the number, what happens next',()=>{
 assert.equal(dailyMessage(200),'Your company has used today’s 200 views from the configurator. More tomorrow, or ask Nmesis to raise it.');
 assert.equal(dailyMessage(1000),'Your company has used today’s 1,000 views from the configurator. More tomorrow, or ask Nmesis to raise it.');
 assert.equal(dailyMessage(1),'Your company has used today’s 1 view from the configurator. More tomorrow, or ask Nmesis to raise it.');
 assert.equal(minuteMessage(60),'Your company has taken 60 views from the configurator in the last minute. Try again in a minute.');
});

test('the day: the allowance is used up, the next view is refused with 429 and nothing is written',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:3,perMinute:60};
 for(let i=1;i<=3;i++){const c=await countFrame(db,'org-a',limit,{now:NOON+i*61_000});assert.equal(c.used,i)}
 await assert.rejects(countFrame(db,'org-a',limit,{now:NOON+5*61_000}),e=>e instanceof FrameLimitError&&e.status===429&&e.limit==='day'&&e.message===dailyMessage(3));
 assert.deepEqual(rows(db).map(r=>r.used),[3],'one row for the company, still at 3');
 // A new day is a new row: the company may take views again.
 const tomorrow=NOON+86_400_000;
 assert.equal((await countFrame(db,'org-a',limit,{now:tomorrow})).used,1);
 assert.deepEqual(rows(db).map(r=>[r.day,r.used]),[[frameDay(NOON),3],[frameDay(tomorrow),1]]);
 // An allowance of 0 refuses at once and writes nothing.
 await assert.rejects(countFrame(db,'org-z',{exempt:false,perDay:0,perMinute:60},{now:NOON}),e=>e.status===429&&e.limit==='day');
 assert.equal(rows(db).filter(r=>r.org_id==='org-z').length,0);
});

test('the minute: 60 a minute per company; the 61st waits for the next minute',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:1000,perMinute:60},start=Date.UTC(2026,11,3,9,30,0);
 for(let i=0;i<60;i++)await countFrame(db,'org-a',limit,{now:start+i*500});
 await assert.rejects(countFrame(db,'org-a',limit,{now:start+59_999}),e=>e instanceof FrameLimitError&&e.status===429&&e.limit==='minute'&&e.message===minuteMessage(60));
 // Another company has its own minute.
 assert.equal((await countFrame(db,'org-b',limit,{now:start+59_999})).used,1);
 // The next minute starts again at 1; the day keeps counting.
 const next=await countFrame(db,'org-a',limit,{now:start+60_000});
 assert.deepEqual([next.used,next.minuteUsed],[61,1]);
 assert.equal(rows(db).find(r=>r.org_id==='org-a').minute,frameMinute(start+60_000));
});

test('when both are reached the day is said; a view the configurator didn’t send goes back to the day',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:2,perMinute:2};
 await countFrame(db,'org-a',limit,{now:NOON});const second=await countFrame(db,'org-a',limit,{now:NOON+1});
 await assert.rejects(countFrame(db,'org-a',limit,{now:NOON+2}),e=>e.limit==='day');
 await giveBack(db,'org-a',second);
 assert.equal(rows(db)[0].used,1,'given back to the day');
 // The minute keeps it (the configurator was still asked): the next view this minute waits.
 await assert.rejects(countFrame(db,'org-a',limit,{now:NOON+3}),e=>e.limit==='minute');
 assert.equal((await countFrame(db,'org-a',limit,{now:NOON+60_000})).used,2,'a minute later the day’s last view is there');
 // Never below zero, and a give-back for a day with no row does nothing.
 await giveBack(db,'org-x',{day:frameDay(NOON),used:1,minuteUsed:1});
 assert.equal(rows(db).filter(r=>r.org_id==='org-x').length,0);
});

test('migration 0014 is the next number after 0013, the only one with its number, and the Postgres test applies it last',()=>{
 const names=readdirSync(new URL('../supabase/migrations/',import.meta.url)).filter(n=>/^\d{4}_/.test(n)).sort();
 assert.equal(names.at(-1),'0014_frame_counts.sql');
 assert.equal(names.at(-2),'0013_brand_fonts.sql');
 assert.equal(names.filter(n=>n.startsWith('0014_')).length,1);
 const pg=readFileSync(new URL('./postgres.test.mjs',import.meta.url),'utf8');
 assert.match(pg,/'0013_brand_fonts\.sql','0014_frame_counts\.sql'\]/);
 assert.match(pg,/MARKS\.push\('frame_counts'\)/,'checked with the other company records: environment, org_id, forced row level security, nothing for the API roles');
});

test('migration 0014: idempotent, one row per company per day and environment, forced row level security, members of the company only',()=>{
 assert.match(migration,/create table if not exists studio\.frame_counts \(/);
 assert.doesNotMatch(migration,/create table (?!if not exists)/i);assert.doesNotMatch(migration,/drop table/i);
 assert.match(migration,/environment text not null default 'production'/);assert.match(migration,/org_id text not null/);
 assert.match(migration,/primary key \(environment, org_id, day\)/);
 assert.match(migration,/alter column environment set default studio\.request_env\(\)/);
 assert.match(migration,/enable row level security/);assert.match(migration,/force row level security/);
 const constraints=[...migration.matchAll(/add constraint (\w+)/g)].map(m=>m[1]);
 assert.deepEqual(constraints,['frame_counts_environment_ck','frame_counts_shape_ck']);
 for(const c of constraints)assert.match(migration,new RegExp(`if not exists \\(select 1 from pg_constraint where conname = '${c}'\\)`),c);
 // One policy, as 0012's company records: this environment; the company's members, or staff (who count against the client they work in).
 assert.deepEqual([...migration.matchAll(/create policy (\w+) on studio\.frame_counts for (\w+)/g)].map(m=>[m[1],m[2]]),[['member_orgs','all']]);
 assert.match(migration,/drop policy if exists member_orgs on studio\.frame_counts/);
 const using=/using \((.*)\)\s*with check \((.*)\);/s.exec(migration);assert.ok(using);
 for(const part of [using[1],using[2]]){assert.match(part,/environment = \(select studio\.request_env\(\)\)/);assert.match(part,/\(select studio\.request_is_staff\(\)\) or org_id = any \(coalesce\(\(select studio\.request_orgs\(\)\), '\{\}'::text\[\]\)\)/)}
 assert.match(migration,/revoke all on studio\.frame_counts from public/);assert.match(migration,/'anon', 'authenticated'/);
 // The counter's statement names exactly the key it conflicts on, so it is one upsert, never a read then a write.
 assert.match(COUNT_FRAME_SQL,/^INSERT INTO frame_counts\(org_id,day,used,minute,minute_used,updated_at\)[\s\S]*ON CONFLICT\(environment,org_id,day\) DO UPDATE[\s\S]*RETURNING used,minute_used$/);
});

test('a failing counter refuses (503, plain words); before migration 0014 the views are not counted, said once in the log',async()=>{
 const lines=[],log=m=>lines.push(m);
 const broken={prepare:()=>({bind:()=>({first:async()=>{throw new Error('connection reset')},run:async()=>undefined})})};
 await assert.rejects(countFrame(broken,'org-a',{exempt:false,perDay:5,perMinute:60},{log}),e=>e instanceof FrameLimitError&&e.status===503&&e.message===COUNTER_DOWN);
 assert.ok(lines.every(l=>!l.includes('connection reset')),'the driver’s words stay out of the log line');
 const missing={prepare:()=>({bind:()=>({first:async()=>{throw new Error('relation "frame_counts" does not exist')},run:async()=>undefined})})};
 const c=await countFrame(missing,'org-a',{exempt:false,perDay:5,perMinute:60},{log});assert.equal(c.uncounted,true);
 await countFrame(missing,'org-a',{exempt:false,perDay:5,perMinute:60},{log});
 assert.equal(lines.filter(l=>/migration 0014/.test(l)).length,1);
});
