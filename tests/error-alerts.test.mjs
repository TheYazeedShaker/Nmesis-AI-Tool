// Error tracking and alerts (lib/error-alerts.ts, docs/error-alerts.md): the log
// line and its group, the email per group with its throttle, Sentry's envelope, and
// the three places that report: fail(), the routes' own catch and a credit
// settlement that cannot be written. Emails and Sentry are mocked.
import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
register('../scripts/verify/hooks.mjs',import.meta.url);
const ea=await import('../lib/error-alerts.ts');
const mailer=await import('../lib/credits/alerts.ts');
const {fail,StudioError}=await import('../lib/studio-server.ts');
const charge=await import('../lib/credits/charge.ts');

const mails=[],logged=[],sent=[];
const realError=console.error,realWarn=console.warn;
// A made-up public key, built so it never reads as a real one in the source.
const KEY='ab'.repeat(16),DSN=`https://${KEY}@errors.example.test/4501`;
beforeEach(()=>{
 mails.length=0;logged.length=0;sent.length=0;
 ea.resetErrorAlertsForTests();
 mailer.setMailer(async m=>{mails.push(m)});
 ea.setSentryTransport(async(url,init)=>{sent.push({url,init});return {ok:true,status:200}});
 process.env.NMESIS_ALERT_EMAIL='ops@example.test';
 delete process.env.SENTRY_DSN;
 console.error=(...a)=>logged.push(a.map(String).join(' '));console.warn=()=>{};
});
afterEach(()=>{console.error=realError;console.warn=realWarn;mailer.setMailer(null);ea.setSentryTransport(null);delete process.env.NMESIS_ALERT_EMAIL;delete process.env.SENTRY_DSN});
const settle=()=>new Promise(r=>setTimeout(r,20));

test('scrub: no email address, key, bearer token, link or long token survives',()=>{
 const out=ea.scrub('Failed for jane.doe@example.test with sk-proj_abcdefgh123 Bearer abc.def at https://db.example.test/x?token=1 and '+'A'.repeat(48));
 assert.doesNotMatch(out,/jane|sk-proj|abc\.def|https?:|AAAA/);
 assert.match(out,/\[email\].*\[redacted\].*Bearer \[redacted\].*\[link\].*\[redacted\]/);
 assert.ok(ea.scrub('x'.repeat(999)).length<=300);
});

test('routeOf: ids, tokens and numbers in a path become :id',()=>{
 assert.equal(ea.routeOf('post','/api/visuals/0a1b2c3d-0000-4000-8000-000000000001'),'POST /api/visuals/:id');
 assert.equal(ea.routeOf('GET','/view/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'),'GET /view/:id');
 assert.equal(ea.routeOf('GET','/api/frames/12345/views'),'GET /api/frames/:id/views');
 assert.equal(ea.routeOf('GET','/app/view/[token]'),'GET /app/view/:id');
});

test('a report logs one [studio-alert] line at once, then emails Nmesis once per group per 30 minutes with the count',async()=>{
 const t0=Date.parse('2026-12-12T10:00:00Z');
 const first=await ea.reportProblem({kind:'server-error',where:'POST /api/generate',status:500,error:new TypeError('Cannot read row 41 of 0a1b2c3d-0000-4000-8000-000000000001')},t0);
 assert.match(first.group,/^[0-9a-f]{8}$/);
 assert.ok(logged.some(l=>l.startsWith('[studio-alert] '+first.group+' {')),'the line carries the group id');
 assert.equal(first.mailed,true);assert.equal(mails.length,1);
 assert.deepEqual(mails[0].to,['ops@example.test']);
 assert.match(mails[0].subject,/^Studio Local: Server error \(500\) at POST \/api\/generate$/);
 assert.match(mails[0].text,/Error: TypeError: Cannot read row 41/);assert.match(mails[0].text,/Seen: Once/);assert.match(mails[0].text,new RegExp('\\[studio-alert\\] '+first.group));
 // The same problem with another id and number is the same group: logged, not emailed again yet.
 const again=await ea.reportProblem({kind:'server-error',where:'POST /api/generate',status:500,error:new TypeError('Cannot read row 7 of 0a1b2c3d-0000-4000-8000-0000000000ff')},t0+60_000);
 assert.equal(again.group,first.group);assert.equal(again.mailed,false);assert.equal(mails.length,1);
 await ea.reportProblem({kind:'server-error',where:'POST /api/generate',status:500,error:new TypeError('Cannot read row 9 of 0a1b2c3d-0000-4000-8000-0000000000ee')},t0+120_000);
 // Thirty minutes after the first email: one more, with how often it happened since.
 const later=await ea.reportProblem({kind:'server-error',where:'POST /api/generate',status:500,error:new TypeError('Cannot read row 3 of 0a1b2c3d-0000-4000-8000-0000000000dd')},t0+31*60_000);
 assert.equal(later.mailed,true);assert.equal(mails.length,2);assert.match(mails[1].text,/Seen: 3 times/);
 // Another route is another group, emailed at once.
 const other=await ea.reportProblem({kind:'server-error',where:'GET /api/library',status:500,error:new TypeError('Cannot read row 3')},t0+31*60_000);
 assert.notEqual(other.group,first.group);assert.equal(other.mailed,true);
});

test('at most 20 alert emails an hour per server, whatever the groups; the lines are still logged',async()=>{
 const t0=Date.parse('2026-12-12T10:00:00Z');
 for(let i=0;i<25;i++)await ea.reportProblem({kind:'server-error',where:`GET /api/route-${String.fromCharCode(97+i)}`,status:500,error:new Error('down')},t0+i);
 assert.equal(mails.length,20);
 assert.equal(logged.filter(l=>l.startsWith('[studio-alert] ')).length,25);
 const nextHour=await ea.reportProblem({kind:'server-error',where:'GET /api/route-z',status:500,error:new Error('down')},t0+3_600_001);
 assert.equal(nextHour.mailed,true);
});

test('no NMESIS_ALERT_EMAIL or no email settings: the line is logged and nothing fails',async()=>{
 delete process.env.NMESIS_ALERT_EMAIL;mailer.setMailer(null);
 const r=await ea.reportProblem({kind:'server-error',status:503,error:new Error('x')});
 assert.equal(r.mailed,false);assert.ok(r.group);assert.ok(logged.some(l=>l.startsWith('[studio-alert] ')));
});

test('Sentry: only with a valid DSN; one envelope with the group as fingerprint, the public key in the header and no secret in the body',async()=>{
 assert.equal(ea.sentryTarget(''),null);assert.equal(ea.sentryTarget(`http://${KEY}@errors.example.test/1`),null);
 assert.equal(ea.sentryTarget('https://errors.example.test/1'),null,'no key');assert.equal(ea.sentryTarget(`https://${KEY}@errors.example.test/name`),null);
 assert.deepEqual(ea.sentryTarget(`https://${KEY}@errors.example.test/sub/4501`),{url:'https://errors.example.test/sub/api/4501/envelope/',key:KEY});
 let r=await ea.reportProblem({kind:'server-error',status:500,error:new Error('no dsn')});
 assert.equal(r.sentry,false);assert.equal(sent.length,0);
 process.env.SENTRY_DSN=DSN;
 r=await ea.reportProblem({kind:'credit-settlement',org:'0000000a-0000-4000-8000-00000000000a',error:new Error('connection to owner@example.test lost'),extra:{hold:'hold-1',credits:8}});
 assert.equal(r.sentry,true);assert.equal(sent.length,1);
 assert.equal(sent[0].url,'https://errors.example.test/api/4501/envelope/');
 assert.match(sent[0].init.headers['X-Sentry-Auth'],new RegExp('sentry_key='+KEY));
 const [head,item,event]=sent[0].init.body.trim().split('\n').map(l=>JSON.parse(l));
 assert.equal(head.event_id,event.event_id);assert.equal(item.type,'event');
 assert.deepEqual(event.fingerprint,[r.group]);assert.equal(event.tags.kind,'credit-settlement');assert.equal(event.tags.company,'0000000a-0000-4000-8000-00000000000a');
 assert.equal(event.exception.values[0].value,'connection to [email] lost');assert.ok(event.exception.values[0].stacktrace.frames.length>0);
 assert.doesNotMatch(sent[0].init.body,/owner@example/);assert.ok(!sent[0].init.body.includes(KEY));
});

test('fail(): an unexpected error answers 500 and is reported; a 5xx StudioError is reported; a 4xx is not',async()=>{
 let r=fail(new TypeError('boom'));assert.equal(r.status,500);
 await settle();assert.equal(mails.length,1);assert.match(mails[0].subject,/Server error \(500\)/);
 r=fail(new StudioError('Image storage is not connected yet. Your draft is still here.',503));assert.equal(r.status,503);
 await settle();assert.equal(mails.length,2);assert.match(mails[1].text,/Image storage is not connected yet/);
 r=fail(new StudioError('Enter a brief.',400));assert.equal(r.status,400);
 await settle();assert.equal(mails.length,2);
 assert.equal(logged.filter(l=>l.startsWith('[studio-alert] ')).length,2);
});

test('the route a report belongs to comes from the request context() opened',async()=>{
 const note=ea.noteRequest(new Request('https://studio.example.test/api/visuals/0a1b2c3d-0000-4000-8000-000000000001',{method:'DELETE'}));
 note.org='0000000a-0000-4000-8000-00000000000a';
 const r=await ea.reportProblem({kind:'server-error',status:500,error:new Error('x')});
 assert.match(r.line,/"where":"DELETE \/api\/visuals\/:id"/);assert.match(r.line,/"company":"0000000a-0000-4000-8000-00000000000a"/);
});

test('a credit settlement that cannot be written is reported as a failed credit charge, and the work is kept',async()=>{
 const broken=new Proxy({},{get:()=>()=>{throw new Error('database unavailable')}});
 const ctx={DB:broken,org:'0000000a-0000-4000-8000-00000000000a',userId:'00000000-0000-4000-8000-0000000000a2',account:{org:{id:'0000000a-0000-4000-8000-00000000000a',name:'Demo Co',kind:'internal'}}};
 const hold={id:'hold-test',billing:'internal',own:false,provider:'openai',costMicros:400_000,tool:'studio.key_visuals',action:'Key visual',credits:0};
 const credits=await charge.settleCredits(ctx,hold);
 assert.equal(credits,0,'the action still returns');
 await settle();
 assert.ok(logged.some(l=>l.startsWith('Credit settlement failed')),'the old log line stays');
 const line=logged.find(l=>l.startsWith('[studio-alert] '));assert.match(line,/"kind":"credit-settlement"/);assert.match(line,/"hold":"hold-test"/);
 assert.equal(mails.length,1);assert.match(mails[0].subject,/A credit charge was not written/);assert.match(mails[0].text,/usage ledger/);
});

test('admin bell: on Production, one row per group per hour, of the Studio\'s own kinds; never on Preview; a failed write never throws',async()=>{
 const rows=[];ea.setBellWriter(async r=>{rows.push(r);return true});
 const before=process.env.VERCEL_ENV;
 try{
  process.env.VERCEL_ENV='preview';
  const preview=await ea.reportProblem({kind:'server-error',where:'GET /api/x',status:500,error:new Error('boom')},1_000);
  assert.equal(preview.bell,false);assert.equal(rows.length,0,'Preview shares the database and stays out of the bell');
  ea.resetErrorAlertsForTests();
  process.env.VERCEL_ENV='production';
  const t0=10*3_600_000;
  const one=await ea.reportProblem({kind:'server-error',where:'GET /api/x',status:500,error:new Error('boom for jane@example.test')},t0);
  assert.equal(one.bell,true);
  const [row]=rows;
  assert.equal(row.kind,'studio_error');assert.equal(row.level,'bad');
  assert.equal(row.title,'Studio: Server error (500) at GET /api/x');
  assert.equal(row.dedupeKey,`studio:${one.group}:10`);
  assert.doesNotMatch(JSON.stringify(row),/jane/);
  assert.equal(row.detail.source,'studio');assert.equal(row.detail.group,one.group);
  await ea.reportProblem({kind:'server-error',where:'GET /api/x',status:500,error:new Error('boom for jane@example.test')},t0+60_000);
  assert.equal(rows.length,1,'a repeat within the hour adds nothing');
  await ea.reportProblem({kind:'server-error',where:'GET /api/x',status:500,error:new Error('boom for jane@example.test')},t0+3_600_000);
  assert.equal(rows.length,2);assert.equal(rows[1].dedupeKey,`studio:${one.group}:11`);
  await ea.reportProblem({kind:'credit-settlement',error:new Error('ledger down'),org:'org-1'},t0);
  assert.equal(rows.at(-1).kind,'studio_credit');assert.match(rows.at(-1).body,/Company: org-1/);
  ea.setBellWriter(async()=>{throw new Error('permission denied for schema ops')});
  const failed=await ea.reportProblem({kind:'request-error',where:'GET /api/y',status:500,error:new Error('other')},t0);
  assert.equal(failed.bell,false);assert.ok(failed.group);
 }finally{ea.setBellWriter(null);if(before===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=before}
});
