// A picture from any public link (Key visual's "Image link"): a direct image address, or a page whose
// og:image / twitter:image names its picture (Behance, a magazine, a brand page). Pinterest pins keep their
// own import (lib/pinterest.ts). Server only.
//
// Safety: https only, no user name or password, the standard port; every address it connects to, each
// redirect included, must be a public one. The check runs in the connection's own DNS lookup
// (guardedFetch), so a name cannot resolve to a public address for the check and a private one for the
// request. Each request has a timeout, the whole import a deadline, and every body a size cap.
import {lookup as dnsLookup} from 'node:dns';
import {request} from 'node:https';
import {isIP,type LookupFunction} from 'node:net';
import {Readable} from 'node:stream';
import {imageDimensions} from './image-dimensions.ts';
import {MAX_REFERENCE_BYTES} from './reference-policy.ts';
import {decode} from './pinterest.ts';

export const LINK_PAGE_BYTES=2_000_000;
const REDIRECTS=5,REQUEST_MS=15_000,IMPORT_MS=45_000;
const IMAGE_TYPES=['image/png','image/jpeg','image/webp'];
export const PRIVATE_ADDRESS='This link points to a private address. Use a public link, or paste or upload the image.';
const UNREACHABLE='This site could not be reached. Check the link, or paste or upload the image.';
const NO_PICTURE='This page has no picture to use. Paste a link to the image itself, or paste or upload it.';

type Fetcher=(url:string,init:{signal:AbortSignal;headers:Record<string,string>})=>Promise<Response>;

/** False for any address that is not on the public internet: private, loopback, link-local, shared, multicast,
 *  reserved and documentation ranges, and IPv6 forms that carry one of those (mapped, NAT64, 6to4). */
export function publicAddress(ip:string):boolean{
 const v=isIP(ip);
 if(v===4){
  const [a,b,c]=ip.split('.').map(Number);
  if(a===0||a===10||a===127||a>=224)return false;
  if(a===100&&b>=64&&b<=127)return false;
  if(a===169&&b===254)return false;
  if(a===172&&b>=16&&b<=31)return false;
  if(a===192&&(b===168||b===0&&(c===0||c===2)||b===88&&c===99))return false;
  if(a===198&&(b===18||b===19||b===51&&c===100))return false;
  if(a===203&&b===0&&c===113)return false;
  return true;
 }
 if(v!==6)return false;
 const g=ipv6Groups(ip);if(!g)return false;
 const v4=(hi:number,lo:number)=>`${hi>>8}.${hi&255}.${lo>>8}.${lo&255}`;
 if(g.slice(0,5).every(x=>x===0)&&(g[5]===0xffff||g[5]===0))return g[5]===0&&g[6]===0&&g[7]<=1?false:publicAddress(v4(g[6],g[7]));
 if(g[0]===0x64&&g[1]===0xff9b&&g.slice(2,6).every(x=>x===0))return publicAddress(v4(g[6],g[7]));
 if(g[0]===0x2002)return publicAddress(v4(g[1],g[2]));
 if((g[0]&0xfe00)===0xfc00||(g[0]&0xffc0)===0xfe80||(g[0]&0xff00)===0xff00)return false;
 if(g[0]===0x2001&&g[1]===0x0db8)return false;
 if(g[0]===0x0100&&g.slice(1,4).every(x=>x===0))return false;
 return true;
}
function ipv6Groups(ip:string):number[]|null{
 let s=ip.toLowerCase().replace(/%.*$/,'');
 const tail=/(\d+\.\d+\.\d+\.\d+)$/.exec(s);
 if(tail){const p=tail[1].split('.').map(Number);s=s.slice(0,-tail[1].length)+((p[0]<<8)|p[1]).toString(16)+':'+((p[2]<<8)|p[3]).toString(16)}
 const [head,rest]=s.split('::');if(s.split('::').length>2)return null;
 const left=head?head.split(':'):[],right=rest!==undefined&&rest?rest.split(':'):[];
 const fill=rest===undefined?0:8-left.length-right.length;if(fill<0)return null;
 const groups=[...left,...Array(fill).fill('0'),...right].map(x=>parseInt(x,16));
 return groups.length===8&&groups.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffff)?groups:null;
}

/** The link as a URL it may open, or an Error in plain words. */
export function checkedLinkUrl(value:string,base?:URL):URL{
 let u:URL;try{u=new URL(value.trim(),base)}catch{throw new Error('Paste a complete link, starting with https://.')}
 if(u.protocol!=='https:')throw new Error('Use a secure link (https://).');
 if(u.username||u.password||(u.port&&u.port!=='443'))throw new Error('Use a plain public link, without a user name or port.');
 const host=u.hostname.replace(/^\[|\]$/g,'').toLowerCase();
 if(isIP(host)?!publicAddress(host):!host.includes('.')||/(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(host))throw new Error(PRIVATE_ADDRESS);
 u.hash='';return u;
}

/** The connection's own DNS lookup: every address the name resolves to must be public. */
export const guardedLookup:LookupFunction=(hostname,options,callback)=>{
 dnsLookup(hostname,{all:true,verbatim:true},(error,addresses)=>{
  if(error){callback(error,'',4);return}
  const list=addresses||[];
  if(!list.length||list.some(a=>!publicAddress(a.address))){callback(Object.assign(new Error(PRIVATE_ADDRESS),{code:'EPRIVATE'}),'',4);return}
  if(options.all)callback(null,list);else callback(null,list[0].address,list[0].family);
 });
};

/** fetch for one public https address: redirects are returned, not followed (the caller checks each one). */
export const guardedFetch:Fetcher=(url,{signal,headers})=>new Promise((resolve,reject)=>{
 const req=request(url,{method:'GET',headers,signal,lookup:guardedLookup},res=>{
  const h=new Headers();
  for(const [k,v] of Object.entries(res.headers))if(typeof v==='string')h.set(k,v);else if(Array.isArray(v))for(const x of v)h.append(k,x);
  const status=res.statusCode||502;
  const empty=[204,304].includes(status)||status<200;
  if(empty)res.resume();
  resolve(new Response(empty?null:Readable.toWeb(res) as ReadableStream<Uint8Array>,{status,headers:h}));
 });
 req.on('error',reject);req.end();
});

async function capped(response:Response,limit:number,tooLarge:string){
 if(Number(response.headers.get('content-length')||0)>limit){await response.body?.cancel().catch(()=>undefined);throw new Error(tooLarge)}
 const reader=response.body?.getReader();if(!reader)return new Uint8Array();
 const chunks:Uint8Array[]=[];let total=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>limit)throw new Error(tooLarge);chunks.push(value)}}
 finally{await reader.cancel().catch(()=>undefined)}
 const bytes=new Uint8Array(total);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}return bytes;
}

/** One public address, following at most five redirects, each checked again. */
async function open(start:URL,accept:string,deadline:AbortSignal,fetcher:Fetcher){
 let target=start;
 for(let hop=0;hop<=REDIRECTS;hop++){
  let r:Response;
  try{r=await fetcher(target.href,{signal:AbortSignal.any([deadline,AbortSignal.timeout(REQUEST_MS)]),headers:{'User-Agent':'Mozilla/5.0 (compatible; StudioLinkImport/1.0)',Accept:accept}})}
  catch(e){const err=e as Error&{code?:string;cause?:{code?:string}};if(err.name==='AbortError'||err.name==='TimeoutError')throw new Error('This link is taking too long. Try again, or paste or upload the image.');throw new Error(err.code==='EPRIVATE'||err.cause?.code==='EPRIVATE'||err.message===PRIVATE_ADDRESS?PRIVATE_ADDRESS:UNREACHABLE)}
  if([301,302,303,307,308].includes(r.status)){await r.body?.cancel().catch(()=>undefined);const location=r.headers.get('location');if(!location)break;target=checkedLinkUrl(location,target);continue}
  if(!r.ok){await r.body?.cancel().catch(()=>undefined);throw new Error(r.status===401||r.status===403?'This page is private or blocks imports. Paste or upload the image instead.':'This link could not be opened. Check it, or paste or upload the image.')}
  return {response:r,url:target};
 }
 throw new Error('This link redirects too many times. Paste the final link instead.');
}

/** The picture a page names for sharing: og:image (or its secure form), then twitter:image, then image_src. */
export function pageImage(html:string,base:URL):{image:URL;title:string}{
 const meta:Record<string,string>={};
 for(const tag of html.match(/<(?:meta|link)\b[^>]*>/gi)||[]){
  const attrs:Record<string,string>={};for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g))attrs[m[1].toLowerCase()]=decode(m[3]);
  const key=(attrs.property||attrs.name||'').toLowerCase();
  if(key&&attrs.content&&!(key in meta))meta[key]=attrs.content.trim();
  if(/^<link/i.test(tag)&&(attrs.rel||'').toLowerCase()==='image_src'&&attrs.href&&!('image_src' in meta))meta.image_src=attrs.href.trim();
 }
 const found=['og:image:secure_url','og:image','og:image:url','twitter:image','twitter:image:src','image_src'].map(k=>meta[k]).find(Boolean);
 if(!found)throw new Error(NO_PICTURE);
 const raw=(meta['og:title']||meta['twitter:title']||decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]||'')).replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim();
 // A page on https may still name its picture with http://: ask for the same address securely.
 let image:URL;try{image=new URL(found,base)}catch{throw new Error(NO_PICTURE)}
 if(image.protocol==='http:')image.protocol='https:';
 return {image:checkedLinkUrl(image.href),title:raw.slice(0,200)||base.hostname};
}

const nameOf=(u:URL)=>{const last=decodeURIComponent(u.pathname.split('/').filter(Boolean).pop()||'').replace(/\.[a-z0-9]{2,5}$/i,'').replace(/[-_]+/g,' ').trim();return (last||u.hostname).slice(0,200)};
const typeOf=(r:Response)=>(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();

async function imageFrom(response:Response):Promise<{bytes:Uint8Array;width:number;height:number;type:string}>{
 const type=typeOf(response);
 if(type&&type!=='application/octet-stream'&&!IMAGE_TYPES.includes(type)){await response.body?.cancel().catch(()=>undefined);throw new Error(type.startsWith('image/')?'This picture’s format isn’t supported. Use a PNG, JPEG or WebP image.':NO_PICTURE)}
 const bytes=await capped(response,MAX_REFERENCE_BYTES,'This picture is larger than 40 MB. Choose a smaller one.');
 return {bytes,...imageDimensions(bytes)};
}

/** The picture behind a public link: the image itself, or the one its page names. */
export async function linkReference(value:string,fetcher:Fetcher=guardedFetch){
 const start=checkedLinkUrl(value),deadline=AbortSignal.timeout(IMPORT_MS);
 const first=await open(start,'text/html,application/xhtml+xml,image/png,image/jpeg,image/webp;q=0.9,*/*;q=0.5',deadline,fetcher);
 const type=typeOf(first.response);
 if(type==='text/html'||type==='application/xhtml+xml'){
  const html=new TextDecoder().decode(await capped(first.response,LINK_PAGE_BYTES,'This page is too large to read. Paste a link to the image itself.'));
  const named=pageImage(html,first.url);
  const picture=await open(named.image,'image/png,image/jpeg,image/webp',deadline,fetcher);
  return {...await imageFrom(picture.response),title:named.title,page:first.url.href};
 }
 return {...await imageFrom(first.response),title:nameOf(first.url),page:first.url.href};
}
