// Checks the studio's configuration, then (unless --offline) the live database and bucket:
//   npm run check:setup            names, formats, database and bucket
//   npm run check:setup -- --offline   names and formats only
import postgres from 'postgres';
import {S3Client,PutObjectCommand,GetObjectCommand,DeleteObjectCommand,HeadObjectCommand} from '@aws-sdk/client-s3';
import {readFile,readdir} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
const env=process.env,offline=process.argv.includes('--offline');
const required=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY','CONFIGURATOR_ORIGIN','DATABASE_URL','DATABASE_URL_DIRECT','S3_REGION','S3_BUCKET','S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY','KEY_ENCRYPTION_SECRET'];
const missing=required.filter(k=>!env[k]?.trim());
for(const key of required)console.log(key+': '+(missing.includes(key)?'MISSING':'set'));
const issues=[],notes=[];
// Which environment's rows this server would read and write (Production and
// Preview share the database; migration 0004).
{const v=(env.VERCEL_ENV||'').trim();
 if(v&&!['production','preview','development'].includes(v))issues.push('VERCEL_ENV must be production, preview or development (found '+v+').');
 else if(!v&&env.NODE_ENV==='production')issues.push('VERCEL_ENV is not set on a production server: the Studio refuses to guess between Production and Preview. Turn on Vercel\'s system environment variables.');
 console.log('Environment: '+(v||'development'));}
// Same rule as lib/secret-crypto.ts (an AES-256 key written as hex). Never print the value.
if(env.KEY_ENCRYPTION_SECRET?.trim()&&!/^[a-f0-9]{64}$/i.test(env.KEY_ENCRYPTION_SECRET.trim()))issues.push('KEY_ENCRYPTION_SECRET must be exactly 64 hex characters (32 bytes), e.g. the output of openssl rand -hex 32. Never change it once keys are saved.');
// Optional: the address sign-in links return to (https, no path; lib/auth/origin.ts).
if(env.STUDIO_PUBLIC_ORIGIN?.trim()){
 let ok=false;try{const u=new URL(env.STUDIO_PUBLIC_ORIGIN.trim().replace(/\/+$/,''));ok=u.protocol==='https:'&&u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password}catch{ok=false}
 if(!ok)issues.push('STUDIO_PUBLIC_ORIGIN must be an https address with no path, e.g. https://studio.example.com.');
}else notes.push('STUDIO_PUBLIC_ORIGIN is not set: sign-in links use the Vercel production or branch address (locally, the address of the request).');
for(const key of ['SUPABASE_URL','CONFIGURATOR_ORIGIN'])if(env[key]){try{const u=new URL(env[key]);if(u.protocol!=='https:'&&u.hostname!=='localhost'&&u.hostname!=='127.0.0.1')issues.push(key+' must use HTTPS.');if(key==='CONFIGURATOR_ORIGIN'&&u.pathname!=='/')issues.push('CONFIGURATOR_ORIGIN is an origin only (no path).')}catch{issues.push(key+' must be a valid URL.')}}
if(env.SUPABASE_SECRET_KEY&&env.SUPABASE_SECRET_KEY===env.SUPABASE_PUBLISHABLE_KEY)issues.push('SUPABASE_SECRET_KEY and SUPABASE_PUBLISHABLE_KEY must be different keys.');
for(const old of ['NEXTAUTH_URL','NEXTAUTH_SECRET','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','STUDIO_ALLOWED_EMAILS','SHARED_OPENAI_OWNER_EMAIL','SHARED_OPENAI_GUEST_EMAILS','CONFIGURATOR_PRESETS','NEXT_PUBLIC_CONFIGURATOR_PRESETS'])if(env[old])notes.push(old+' is no longer used (Supabase sign-in, company accounts and configurators replace it); remove it.');
const dbUrl=(key,port)=>{if(!env[key])return;try{const u=new URL(env[key]);if(!/^postgres(ql)?:$/.test(u.protocol))issues.push(key+' must be a postgres:// connection string.');else if(u.port&&u.port!==port)notes.push(key+' normally uses port '+port+' (found '+u.port+').')}catch{issues.push(key+' must be a valid connection string.')}};
dbUrl('DATABASE_URL','6543');dbUrl('DATABASE_URL_DIRECT','5432');
// S3: Nmesis's own provider keys (server-only). Without one, that provider works only
// for companies that connected their own key (studio.own_keys). Never print a value.
for(const key of ['OPENAI_API_KEY','GOOGLE_AI_API_KEY','HIGGSFIELD_API_KEY','TOPAZ_API_KEY'])if(!env[key]?.trim())notes.push(key+' is not set: companies without their own key cannot use that provider here.');
if(!(env.EMAIL_API_URL?.trim()&&env.EMAIL_API_KEY?.trim()&&env.EMAIL_FROM?.trim()))notes.push('EMAIL_API_URL, EMAIL_API_KEY and EMAIL_FROM are not all set: the 80% / 100% credit emails, the Nmesis provider alerts and the error alerts are logged, not sent.');
else{try{if(new URL(env.EMAIL_API_URL).protocol!=='https:')issues.push('EMAIL_API_URL must be an https address.')}catch{issues.push('EMAIL_API_URL is not a valid address.')}}
if(!env.NMESIS_ALERT_EMAIL?.trim())notes.push('NMESIS_ALERT_EMAIL is not set: a Nmesis provider account with no credit, server errors and failed credit charges are only logged.');
// Error tracking (docs/error-alerts.md): optional; without it errors are logged and emailed only.
if(env.SENTRY_DSN?.trim()){try{const u=new URL(env.SENTRY_DSN.trim());if(u.protocol!=='https:'||!u.username||!/\/\d+$/.test(u.pathname))issues.push('SENTRY_DSN must be the project\'s https DSN from Sentry (https://<key>@<host>/<project number>).')}catch{issues.push('SENTRY_DSN is not a valid address.')}}else notes.push('SENTRY_DSN is not set: server errors are logged and emailed, not sent to Sentry.');
const ssl=url=>/[?&]sslmode=disable\b/.test(url)?false:'require';

async function checkDatabase(){
 const sql=postgres(env.DATABASE_URL,{max:1,prepare:false,connect_timeout:10,idle_timeout:5,ssl:ssl(env.DATABASE_URL),connection:{application_name:'nmesis-studio-check',search_path:'studio'},onnotice:()=>{}});
 try{
  const [who]=await sql`select current_user as role, current_schema() as schema, to_regnamespace('studio') is not null as has_schema`;
  console.log('Database: connected as '+who.role);
  if(!who.has_schema){issues.push('Database: schema "studio" does not exist. Run docs/supabase-setup.sql, then npm run db:migrate.');return}
  if(who.schema!=='studio')issues.push('Database: search_path does not start with "studio" (got '+who.schema+'). Run the ALTER ROLE ... SET search_path line in docs/supabase-setup.sql.');
  const [role]=await sql`select rolsuper,rolbypassrls from pg_roles where rolname=current_user`;
  if(role.rolsuper||role.rolbypassrls)issues.push('Database: connect as the studio role, not an administrator (it must not bypass row level security).');
  const [pub]=await sql`select count(*)::int as readable from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind in ('r','v','m','p','f') and has_table_privilege(c.oid,'SELECT')`;
  if(pub.readable)issues.push('Database: the studio role can read '+pub.readable+' relation(s) in schema public; it must reach only schema studio.');
  else console.log('Database: studio role cannot read schema public');
  // S3: the balance and the ledger function from setup SQL section 6.
  const [credits]=await sql`select
    case when to_regprocedure('accounts.credits_balance(uuid)') is null then false else has_function_privilege(to_regprocedure('accounts.credits_balance(uuid)'),'execute') end as balance,
    case when to_regprocedure('accounts.record_usage(uuid,text,text,numeric,text,numeric,text,jsonb)') is null then false else has_function_privilege(to_regprocedure('accounts.record_usage(uuid,text,text,numeric,text,numeric,text,jsonb)'),'execute') end as record`;
  if(!credits.balance||!credits.record)issues.push('Database: accounts.credits_balance or accounts.record_usage is not available to the studio role, so every paid action is refused. Run section 6 of docs/supabase-setup.sql.');
  else console.log('Database: credits balance and ledger function available');
  const [ledger]=await sql`select to_regclass('studio.__studio_migrations') is not null as present`;
  const applied=new Map(ledger.present?(await sql`select name,sha256 from studio.__studio_migrations`).map(r=>[r.name,r.sha256]):[]);
  const folder=new URL('../supabase/migrations/',import.meta.url);const pending=[];
  for(const name of (await readdir(folder)).filter(x=>/^\d{4}_[a-z0-9_]+\.sql$/.test(x)).sort()){
   const hash=createHash('sha256').update(await readFile(new URL(name,folder),'utf8')).digest('hex');
   if(!applied.has(name))pending.push(name);else if(applied.get(name)!==hash)issues.push('Database: applied migration '+name+' differs from the file in this checkout.');
  }
  if(pending.length)issues.push('Database: migrations not applied: '+pending.join(', ')+'. Run npm run db:migrate.');
  else console.log('Database: migrations current ('+applied.size+')');
  // The read-only accounts grants (docs/supabase-setup.sql, section 5).
  const [acc]=await sql`select to_regclass('accounts.studio_memberships') is not null as views,
   coalesce(has_function_privilege(current_user,to_regprocedure('accounts.entitlements(uuid)'),'execute'),false) as ent,
   coalesce(has_function_privilege(current_user,to_regprocedure('accounts.studio_accept_membership(uuid)'),'execute'),false) as accept`;
  if(!acc.views||!acc.ent||!acc.accept)issues.push('Database: the accounts views and grants are missing. Run section 5 of docs/supabase-setup.sql.');
  else console.log('Database: accounts views and grants present');
  // The admin's bell (docs/supabase-setup.sql, section 8): where ops.alerts exists.
  const [bell]=await sql`select to_regclass('ops.alerts') is not null as present,
   case when to_regclass('ops.alerts') is null then false else has_table_privilege(current_user,'ops.alerts','insert') end as insert`;
  if(bell.present&&!bell.insert)issues.push('Database: Studio errors cannot reach the admin bell. Run section 8 of docs/supabase-setup.sql.');
  else if(bell.present)console.log('Database: admin bell grant present');
 }catch(e){issues.push('Database: '+(e instanceof Error?e.message:'connection failed'))}
 finally{await sql.end({timeout:5})}
}

async function checkBucket(){
 const endpoint=env.S3_ENDPOINT?.trim()||undefined;
 const s3=new S3Client({region:env.S3_REGION,endpoint,forcePathStyle:!!endpoint&&env.S3_FORCE_PATH_STYLE==='true',credentials:{accessKeyId:env.S3_ACCESS_KEY_ID,secretAccessKey:env.S3_SECRET_ACCESS_KEY},requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',requestHandler:{requestTimeout:15000,connectionTimeout:5000}});
 const Bucket=env.S3_BUCKET,Key='staging/setup-check/'+randomUUID(),body='nmesis-studio-probe';
 try{
  await s3.send(new PutObjectCommand({Bucket,Key,Body:body,ContentType:'text/plain',IfNoneMatch:'*'}));
  const got=await s3.send(new GetObjectCommand({Bucket,Key}));if(await got.Body?.transformToString()!==body)issues.push('Bucket: the probe object read back differently.');
  try{await s3.send(new PutObjectCommand({Bucket,Key,Body:body,IfNoneMatch:'*'}));issues.push('Bucket: conditional create (If-None-Match) was not enforced.')}catch(e){if(e?.$metadata?.httpStatusCode!==412&&e?.$metadata?.httpStatusCode!==409)throw e}
  await s3.send(new DeleteObjectCommand({Bucket,Key}));
  try{await s3.send(new HeadObjectCommand({Bucket,Key}));issues.push('Bucket: the probe object was not deleted.')}catch(e){if(e?.$metadata?.httpStatusCode!==404)throw e}
  console.log('Bucket: put, conditional put, get and delete under staging/ work');
 }catch(e){issues.push('Bucket: '+(e instanceof Error?e.name+' '+e.message:'request failed'))}
}

if(!offline&&!missing.includes('DATABASE_URL'))await checkDatabase();
if(!offline&&!['S3_REGION','S3_BUCKET','S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY'].some(k=>missing.includes(k)))await checkBucket();
for(const note of notes)console.log('Note: '+note);
if(missing.length||issues.length){console.error(issues.join('\n'));console.error('Complete .env.local or the matching Vercel environment settings.');process.exitCode=1}
else console.log(offline?'Configuration fields are present. Live database and bucket checks were skipped (--offline).':'Configuration, database and bucket checks passed.');
