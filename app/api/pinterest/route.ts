export const runtime='nodejs';
export const maxDuration=300;
import {bucket,context,fail,imageKey,readJson,StudioError} from '@/lib/studio-server';
import {isPinterestHost,pinterestReference,highestPinterestImage} from '@/lib/pinterest';
import {linkReference} from '@/lib/link-image';
import {PREPARED_REFERENCE_BYTES} from '@/lib/reference-policy';
import {countUsage,usageAllowance,UsageLimitError} from '@/lib/usage-limits';
// A reference picture from a link: a Pinterest pin (its largest image), or any public link: an image's own
// address, or a page (Behance, a magazine…) whose sharing picture is used (lib/link-image.ts).
const pinterestLink=(value:string)=>{try{return isPinterestHost(new URL(value.trim()).hostname)}catch{return false}};
export async function POST(request:Request){try{
 const ctx=await context(request,true),store=bucket(ctx.BUCKET),data=await readJson(request);
 if(typeof data.url!=='string'||!data.url.trim()||data.url.length>2000)throw new StudioError('Paste a link to an image, or to a page that shows one.');
 let picture:{bytes:Uint8Array;width:number;height:number;type:string;title:string;pin:string;original:boolean};
 try{
  if(pinterestLink(data.url)){const reference=await pinterestReference(data.url),asset=await highestPinterestImage(reference.image);picture={...asset,title:reference.title,pin:reference.pin}}
  else{const found=await linkReference(data.url);picture={bytes:found.bytes,width:found.width,height:found.height,type:found.type,title:found.title,pin:'',original:true}}
 }
 catch(e){throw new StudioError(e instanceof Error&&e.name==='Error'?e.message:'This link is taking too long. Try again, or paste or upload the image.',422)}
 // A picture from a link is an upload for the company's daily limits, counted once it is fetched and before it is kept.
 if(ctx.DB)try{await countUsage(ctx.DB,ctx.org,'upload',usageAllowance({org:ctx.account.org,entitlements:ctx.account.entitlements},'upload'),{bytes:picture.bytes.byteLength})}catch(e){if(e instanceof UsageLimitError)throw new StudioError(e.message,e.status);throw e}
 const id=crypto.randomUUID(),needsPreparation=picture.bytes.length>PREPARED_REFERENCE_BYTES;
 // Large originals stay separate until the browser has prepared a model-safe copy.
 await store.put(needsPreparation?ctx.prefix+'originals/'+id:imageKey(ctx.prefix,id),picture.bytes,{httpMetadata:{contentType:picture.type}});
 return Response.json({id,url:'/api/assets/'+id+(needsPreparation?'?original=1':''),name:picture.title,pin:picture.pin,width:picture.width,height:picture.height,original:picture.original,needsPreparation},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return fail(e)}}
