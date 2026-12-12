// A client's own address, /brands/<market>/<brand> (lib/brand-address.ts,
// app/brands/[market]/[brand]/page.tsx and ./open/route.ts, docs/brand-addresses.md).
// The open route runs against the real openCompany and the in-memory directory,
// as the company deep link's checks do in tests/accounts-access.test.mjs.
import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {register} from 'node:module';
import {state,memoryDirectory} from './support/state.mjs';
register('../scripts/verify/hooks.mjs',{parentURL:import.meta.url,data:{stubs:{
 '@/lib/studio-context':new URL('./support/stub-context.mjs',import.meta.url).href,
 '@/lib/accounts/directory':new URL('./support/stub-directory.mjs',import.meta.url).href,
 'next/headers':new URL('./support/stub-headers.mjs',import.meta.url).href,
}}});
const lib=await import('../lib/brand-address.ts');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ORG_G=id(0x61),ORG_M=id(0x62),ORG_X=id(0x63),ORG_N=id(0x1);
const G1={id:id(0x611),email:'g1@example.test'},M1={id:id(0x621),email:'m1@example.test'},BOTH={id:id(0x631),email:'both@example.test'};
const T={id:id(0x71),email:'staff@example.test',aal:'aal2'},T0={...T,aal:'aal1'};
const full={legacy:false,status:'active',planId:'enterprise',planName:'Enterprise',endsOn:null,features:{'studio.enabled':true}};
const ORIGIN='http://studio.test';
let route;
before(async()=>{
 state.directory=memoryDirectory({
  orgs:[{id:ORG_G,name:'Global Co',kind:'client'},{id:ORG_M,name:'Market Co',kind:'client'},{id:ORG_X,name:'Other Co',kind:'client'},{id:ORG_N,name:'Nmesis',kind:'internal'}],
  members:[{userId:G1.id,orgId:ORG_G,role:'owner',status:'active'},{userId:M1.id,orgId:ORG_M,role:'creator',status:'active'},{userId:BOTH.id,orgId:ORG_X,role:'owner',status:'active'},{userId:BOTH.id,orgId:ORG_G,role:'viewer',status:'active'}],
  staff:{[T.id]:'ops'},
  entitlements:{[ORG_G]:full,[ORG_M]:full,[ORG_X]:full},
  // Global Co works as two brands; Market Co as one market's brand (the "<brand>-<market>" id).
  brands:{[ORG_G]:[{id:'demo',name:'Demo'},{id:'other',name:'Other'}],[ORG_M]:[{id:'demo-uae',name:'Demo uae'}],[ORG_X]:[{id:'xbrand',name:'X'}]},
  grants:{},
 });
 route=await import('@/app/brands/[market]/[brand]/open/route.ts');
});
const as=(user,chosenOrg=null)=>{state.user=user;state.chosenOrg=chosenOrg;state.chosenBrand=null;state.cookies=new Map(chosenOrg?[['studio_org',{value:chosenOrg}]]:[])};
async function open(market,brand){
 const r=await route.GET(new Request(`${ORIGIN}/brands/${market}/${brand}/open`,{redirect:'manual'}),{params:Promise.resolve({market,brand})});
 return {status:r.status,location:r.headers.get('location'),org:state.cookies.get('studio_org')?.value,brand:state.cookies.get('studio_brand')?.value};
}

test('an address names a brand of the master list: global is the brand itself, a market adds its suffix',()=>{
 assert.deepEqual(lib.brandAddress('global','demo'),{market:'global',brand:'demo',brandId:'demo',path:'/brands/global/demo'});
 assert.deepEqual(lib.brandAddress('uae','demo'),{market:'uae',brand:'demo',brandId:'demo-uae',path:'/brands/uae/demo'});
 assert.equal(lib.brandAddress('Global','Demo').path,'/brands/global/demo','any case, one canonical path');
 for(const [m,b] of [['global',''],['','demo'],['global','de mo'],['global','../x'],['global','-demo'],['global','demo-'],['global','a'.repeat(41)],[null,'demo'],['global',{}]])assert.equal(lib.brandAddress(m,b),null,`${m}/${b}`);
 assert.deepEqual(lib.brandOwners('demo',new Map([[ORG_G,[{id:'demo'}]],[ORG_M,[{id:'demo-uae'}]]])),[ORG_G]);
 assert.equal(lib.atBrand({brand:{id:'demo'},brands:[{id:'demo'}]},lib.brandAddress('global','demo')),true);
 assert.equal(lib.atBrand({brand:{id:'other'},brands:[{id:'demo'},{id:'other'}]},lib.brandAddress('global','demo')),false);
 assert.equal(lib.contextProblemPath('signed_out','/brands/global/demo'),'/signin?next=%2Fbrands%2Fglobal%2Fdemo');
 assert.equal(lib.contextProblemPath('mfa_required','/brands/global/demo'),'/auth/code?next=%2Fbrands%2Fglobal%2Fdemo');
 assert.equal(lib.contextProblemPath('no_company','/x'),'/auth/no-company');
});

test('a member opens their own brand, kept like the switcher, and comes back to the address',async()=>{
 as(G1);
 let r=await open('global','demo');
 assert.equal(r.status,303);assert.equal(r.location,ORIGIN+'/brands/global/demo');assert.equal(r.org,ORG_G);assert.equal(r.brand,'demo');
 // The company's second brand is its own address.
 as(G1,ORG_G);r=await open('global','other');assert.equal(r.location,ORIGIN+'/brands/global/other');assert.equal(r.brand,'other');
 // A market's brand is its own company.
 as(M1);r=await open('uae','demo');assert.equal(r.location,ORIGIN+'/brands/uae/demo');assert.equal(r.org,ORG_M);assert.equal(r.brand,'demo-uae');
 // Someone in two companies: the address opens the one that owns the brand, not the last chosen.
 as(BOTH,ORG_X);r=await open('global','demo');assert.equal(r.org,ORG_G);assert.equal(r.brand,'demo');
});

test('someone else’s brand, an unknown one or a malformed address opens nothing',async()=>{
 as(M1);let r=await open('global','demo');
 assert.equal(r.location,ORIGIN+'/?opened=refused');assert.equal(r.org,undefined);assert.equal(r.brand,undefined);
 as(G1);r=await open('uae','demo');assert.equal(r.location,ORIGIN+'/?opened=refused','a market is its own brand');assert.equal(r.org,undefined);
 r=await open('global','nobody');assert.equal(r.location,ORIGIN+'/?opened=refused','a client never hears whether a brand exists');
 r=await open('global','..');assert.equal(r.location,ORIGIN+'/?opened=refused');
});

test('staff: the code first, then support access decides; no company with the brand is said to staff only',async()=>{
 as(T0);let r=await open('global','demo');
 assert.equal(r.location,ORIGIN+'/auth/code?next='+encodeURIComponent('/brands/global/demo'));assert.equal(r.org,undefined);
 as(T);r=await open('global','demo');assert.equal(r.location,ORIGIN+'/?opened=support');assert.equal(r.org,undefined);
 state.directory.grants[ORG_G]=Date.now()+3_600_000;
 try{as(T);r=await open('global','demo');assert.equal(r.location,ORIGIN+'/brands/global/demo');assert.equal(r.org,ORG_G);assert.equal(r.brand,'demo')}
 finally{delete state.directory.grants[ORG_G]}
 as(T);r=await open('global','nobody');assert.equal(r.location,ORIGIN+'/?opened=no-brand');
});

test('signed out: sign in, then back to the address',async()=>{
 as(null);const r=await open('global','demo');
 assert.equal(r.location,ORIGIN+'/signin?next='+encodeURIComponent('/brands/global/demo'));
});

test('the page shows Home only when the workspace is already that brand, and the address stays behind sign-in',()=>{
 const page=readFileSync(new URL('../app/brands/[market]/[brand]/page.tsx',import.meta.url),'utf8');
 assert.match(page,/getStudioContext\(\)/);assert.match(page,/atBrand\(got\.ctx,address\)/);assert.match(page,/redirect\(address\.path\+'\/open'\)/);assert.match(page,/<HomePage\/>/);
 const proxy=readFileSync(new URL('../proxy.ts',import.meta.url),'utf8'),PUBLIC=new Function('return '+proxy.match(/const PUBLIC=(\/.*\/);/)[1])();
 assert.equal(PUBLIC.test('/brands/global/demo'),false,'a brand address needs sign-in');
 // The company switcher goes Home from a brand address instead of reloading it (which would open that brand again).
 assert.match(readFileSync(new URL('../components/studio-topbar.tsx',import.meta.url),'utf8'),/location\.pathname\.startsWith\('\/brands\/'\)\)location\.assign\('\/'\)/);
});
