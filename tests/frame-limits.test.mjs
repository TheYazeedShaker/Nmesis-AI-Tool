// Frame limits per company (owner, 2026-12-03): the config, the allowance from the plan, and the
// counter itself (one row per company per day, one atomic upsert) on the in-memory SQLite stand-in
// built from the migrations. tests/postgres.test.mjs runs the same statement on Postgres, with row
// level security and requests at once; tests/frame-storage.test.mjs drives the real route.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {FRAME_LIMITS,FRAMES_PER_DAY_KEYS,framesPerDay,frameAllowance,countFrame,giveBack,keptView,dailyMessage,minuteMessage,frameDay,frameMinute,FrameLimitError,COUNTER_DOWN,COUNT_FRAME_SQL,TAKEN_AGAIN_SQL,KEEP_VIEW_SQL} from '../lib/frame-limits.ts';
import {sqliteDatabase} from './support/state.mjs';

const plan=(planId,features={})=>({legacy:false,status:'active',planId,planName:planId?planId[0].toUpperCase()+planId.slice(1):null,endsOn:null,features:{'studio.enabled':true,...features}});
const NOON=Date.UTC(2026,11,3,12,0,5);
const migration=readFileSync(new URL('../supabase/migrations/0014_frame_counts.sql',import.meta.url),'utf8').replace(/--[^\n]*/g,'');
const migration15=readFileSync(new URL('../supabase/migrations/0015_frame_views.sql',import.meta.url),'utf8').replace(/--[^\n]*/g,'');
const views=db=>db.raw.prepare('SELECT org_id,day,view_key FROM frame_views ORDER BY org_id,day,view_key').all().map(r=>({...r}));
// Two views' keys (lib/frame-take.ts hashes a view's reference to 32 hex characters).
const V1='1'.repeat(32),V2='2'.repeat(32);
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

test('migrations 0014 and 0015 follow 0013, one file each, and the Postgres test applies them in order',()=>{
 const names=readdirSync(new URL('../supabase/migrations/',import.meta.url)).filter(n=>/^\d{4}_/.test(n)).sort();
 const at=names.indexOf('0013_brand_fonts.sql');
 assert.deepEqual(names.slice(at,at+3),['0013_brand_fonts.sql','0014_frame_counts.sql','0015_frame_views.sql']);
 for(const n of ['0014_','0015_'])assert.equal(names.filter(m=>m.startsWith(n)).length,1,n);
 const pg=readFileSync(new URL('./postgres.test.mjs',import.meta.url),'utf8');
 assert.match(pg,/'0013_brand_fonts\.sql','0014_frame_counts\.sql','0015_frame_views\.sql'[,\]]/);
 for(const t of ['frame_counts','frame_views'])assert.match(pg,new RegExp(`MARKS\\.push\\('${t}'\\)`),'checked with the other company records: environment, org_id, forced row level security, nothing for the API roles');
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

// ── Distinct views, not requests (owner, 2026-12-06) ─────────────────────────────────────────────
test('the day counts each view once: the same view again that day is free; a different one is counted, and refused once the allowance is used',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:1,perMinute:60};
 const first=await countFrame(db,'org-a',limit,{view:V1,now:NOON});
 assert.deepEqual([first.used,first.view,first.free],[1,V1,undefined],'a new view is counted');
 await keptView(db,'org-a',first,{now:NOON});
 assert.deepEqual(views(db),[{org_id:'org-a',day:frameDay(NOON),view_key:V1}],'and recorded once kept');
 // The same view again (Use this view again on the same angle): free for the day, still one of the minute's.
 for(let i=1;i<=3;i++){const again=await countFrame(db,'org-a',limit,{view:V1,now:NOON+i});assert.deepEqual([again.used,again.free,again.minuteUsed],[1,true,1+i])}
 await keptView(db,'org-a',{day:frameDay(NOON),used:1,minuteUsed:2,free:true});
 assert.equal(views(db).length,1,'a free view records nothing');
 // A different view: the allowance (1) is used, so it is refused with the day's sentence and nothing is written.
 await assert.rejects(countFrame(db,'org-a',limit,{view:V2,now:NOON+10}),e=>e instanceof FrameLimitError&&e.status===429&&e.limit==='day'&&e.message===dailyMessage(1));
 assert.deepEqual(rows(db).map(r=>[r.used,r.minute_used]),[[1,4]]);assert.equal(views(db).length,1);
 // Per company: another company's same view is its own, counted for it.
 assert.equal((await countFrame(db,'org-b',limit,{view:V1,now:NOON})).free,undefined);
 // A new day: the same view is new again.
 const tomorrow=NOON+86_400_000,next=await countFrame(db,'org-a',limit,{view:V1,now:tomorrow});
 assert.deepEqual([next.used,next.free],[1,undefined]);
});

test('the minute still counts every request: the same view again is refused when the minute is full, said as the minute',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:1,perMinute:3},start=Date.UTC(2026,11,6,9,30,0);
 await keptView(db,'org-a',await countFrame(db,'org-a',limit,{view:V1,now:start}),{now:start});
 for(let i=1;i<3;i++)assert.equal((await countFrame(db,'org-a',limit,{view:V1,now:start+i})).free,true);
 // The day is used too (1 of 1), but this view is free for the day: only the minute stops it.
 await assert.rejects(countFrame(db,'org-a',limit,{view:V1,now:start+3}),e=>e.status===429&&e.limit==='minute'&&e.message===minuteMessage(3));
 assert.deepEqual(rows(db).map(r=>[r.used,r.minute_used]),[[1,3]],'nothing written for the refused request');
 // The next minute: free again.
 const later=await countFrame(db,'org-a',limit,{view:V1,now:start+60_000});
 assert.deepEqual([later.used,later.minuteUsed,later.free],[1,1,true]);
});

test('an allowance of 0 refuses the first view too, in the statement itself; nothing is written',async()=>{
 const db=sqliteDatabase(),day=frameDay(NOON),minute=frameMinute(NOON);
 // The statements on their own (no caller's check before them): no row back, no row written.
 assert.equal(await db.prepare(COUNT_FRAME_SQL).bind('org-z',day,minute,NOON,0,0,60).first(),null);
 assert.equal(rows(db).length,0);
 assert.equal(await db.prepare(TAKEN_AGAIN_SQL).bind(minute,minute,NOON,'org-z',day,0,minute,60,V1).first(),null);
 // Through countFrame, with and without a view: the day's sentence, and still nothing written.
 for(const view of [undefined,V1])await assert.rejects(countFrame(db,'org-z',{exempt:false,perDay:0,perMinute:60},{view,now:NOON}),e=>e.status===429&&e.limit==='day'&&e.message===dailyMessage(0));
 assert.equal(rows(db).length,0);assert.equal(views(db).length,0);
 // A company that took a view, then had its allowance set to 0 the same day: the same view again is refused too.
 const c=await countFrame(db,'org-y',{exempt:false,perDay:5,perMinute:60},{view:V1,now:NOON});await keptView(db,'org-y',c,{now:NOON});
 await assert.rejects(countFrame(db,'org-y',{exempt:false,perDay:0,perMinute:60},{view:V1,now:NOON+1}),e=>e.limit==='day');
 assert.equal(await db.prepare(TAKEN_AGAIN_SQL).bind(minute,minute,NOON+1,'org-y',day,0,minute,60,V1).first(),null);
 // The first view of a day with an allowance of 1 is still taken.
 assert.equal(await db.prepare(COUNT_FRAME_SQL).bind('org-x',day,minute,NOON,1,1,60).first().then(r=>r.used),1);
});

test('a new view the configurator didn’t send goes back to the day and isn’t recorded; a free one has nothing to give back',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:1,perMinute:60};
 const lost=await countFrame(db,'org-a',limit,{view:V1,now:NOON});
 await giveBack(db,'org-a',lost);
 assert.equal(rows(db)[0].used,0);assert.equal(views(db).length,0);
 // So the next view (this one or another) is the day's first.
 const kept=await countFrame(db,'org-a',limit,{view:V2,now:NOON+1});assert.equal(kept.used,1);await keptView(db,'org-a',kept,{now:NOON+1});
 // The same view again, then not sent: nothing comes off the day.
 const again=await countFrame(db,'org-a',limit,{view:V2,now:NOON+2});assert.equal(again.free,true);
 await giveBack(db,'org-a',again);
 assert.equal(rows(db)[0].used,1);
});

test('two requests for the same new view at once: each holds one of the day’s views, the one kept second gives its back',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:5,perMinute:60};
 const a=await countFrame(db,'org-a',limit,{view:V1,now:NOON}),b=await countFrame(db,'org-a',limit,{view:V1,now:NOON+1});
 assert.deepEqual([a.used,b.used],[1,2],'neither was kept yet, so both are counted');
 await keptView(db,'org-a',a,{now:NOON+2});await keptView(db,'org-a',b,{now:NOON+3});
 assert.equal(rows(db)[0].used,1,'the view is counted once');assert.equal(views(db).length,1);
 // The statement that records a view names the key it conflicts on: one insert, never a read then a write.
 assert.match(KEEP_VIEW_SQL,/^INSERT INTO frame_views\(org_id,day,view_key,created_at\)[\s\S]*ON CONFLICT\(environment,org_id,day,view_key\) DO NOTHING RETURNING view_key$/);
 assert.match(TAKEN_AGAIN_SQL,/^UPDATE frame_counts SET[\s\S]*EXISTS\(SELECT 1 FROM frame_views WHERE[\s\S]*RETURNING used,minute_used$/);
});

test('a request refused while another was keeping the same view is answered free, not with the minute',async()=>{
 const db=sqliteDatabase(),limit={exempt:false,perDay:1,perMinute:60};
 const first=await countFrame(db,'org-a',limit,{view:V1,now:NOON});
 // The second arrives while the first's frame is fetched: the first holds the day's only view, and is kept
 // just after the second's count is refused.
 const racing={prepare:sql=>{const s=db.prepare(sql);return {bind:(...v)=>{const b=s.bind(...v);return {first:async()=>{const r=await b.first();if(sql===COUNT_FRAME_SQL&&!r)await keptView(db,'org-a',first,{now:NOON});return r},run:()=>b.run()}}}}};
 const second=await countFrame(racing,'org-a',limit,{view:V1,now:NOON+1});
 assert.equal(second.free,true);assert.deepEqual(rows(db).map(r=>[r.used,r.minute_used]),[[1,2]]);
});

test('before migration 0015 every request counts, as before it, said once in the log; a failing record is logged and the view stays counted',async()=>{
 const lines=[],log=m=>lines.push(m);
 const db=sqliteDatabase();db.raw.exec('DROP TABLE frame_views');
 const limit={exempt:false,perDay:2,perMinute:60};
 const c=await countFrame(db,'org-a',limit,{view:V1,now:NOON,log});assert.deepEqual([c.used,c.view],[1,undefined]);
 await keptView(db,'org-a',c,{log});
 assert.equal((await countFrame(db,'org-a',limit,{view:V1,now:NOON+1,log})).used,2,'the same view counts again until 0015 runs');
 await assert.rejects(countFrame(db,'org-a',limit,{view:V1,now:NOON+2,log}),e=>e.limit==='day');
 assert.equal(lines.filter(l=>/migration 0015/.test(l)).length,1);
 // A record that fails for another reason: logged by name only, never thrown; the view stays counted (taking it again counts again).
 const failing={prepare:sql=>({bind:()=>({first:async()=>{if(sql.startsWith('INSERT INTO frame_views'))throw new Error('connection reset');return null},run:async()=>undefined})})};
 const before=lines.length;await keptView(failing,'org-a',{day:frameDay(NOON),used:1,minuteUsed:1,view:V1},{log});
 assert.deepEqual(lines.slice(before),['Frame view record failed: Error']);
});

test('migration 0015: idempotent, one row per company, day, environment and view, forced row level security, members of the company only',()=>{
 assert.match(migration15,/create table if not exists studio\.frame_views \(/);
 assert.doesNotMatch(migration15,/create table (?!if not exists)/i);assert.doesNotMatch(migration15,/drop table/i);
 assert.match(migration15,/environment text not null default 'production'/);assert.match(migration15,/org_id text not null/);
 assert.match(migration15,/primary key \(environment, org_id, day, view_key\)/);
 assert.match(migration15,/alter column environment set default studio\.request_env\(\)/);
 assert.match(migration15,/enable row level security/);assert.match(migration15,/force row level security/);
 const constraints=[...migration15.matchAll(/add constraint (\w+)/g)].map(m=>m[1]);
 assert.deepEqual(constraints,['frame_views_environment_ck','frame_views_shape_ck']);
 for(const c of constraints)assert.match(migration15,new RegExp(`if not exists \\(select 1 from pg_constraint where conname = '${c}'\\)`),c);
 assert.match(migration15,/view_key ~ '\^\[0-9a-f\]\{32\}\$'/);
 assert.deepEqual([...migration15.matchAll(/create policy (\w+) on studio\.frame_views for (\w+)/g)].map(m=>[m[1],m[2]]),[['member_orgs','all']]);
 const using=/using \((.*)\)\s*with check \((.*)\);/s.exec(migration15);assert.ok(using);
 for(const part of [using[1],using[2]]){assert.match(part,/environment = \(select studio\.request_env\(\)\)/);assert.match(part,/\(select studio\.request_is_staff\(\)\) or org_id = any \(coalesce\(\(select studio\.request_orgs\(\)\), '\{\}'::text\[\]\)\)/)}
 assert.match(migration15,/revoke all on studio\.frame_views from public/);assert.match(migration15,/'anon', 'authenticated'/);
 // 0014 is applied in Production: it is not edited.
 assert.doesNotMatch(migration,/frame_views/);
});