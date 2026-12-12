import {readStudioForm} from '@/lib/portable/uploads';
export const runtime='nodejs';
export const maxDuration=300;
import {validId as referenceIdValid} from '@/lib/studio-server';
import {requireFeature} from '@/lib/accounts/plan';
import {bucket,context,fail,imageKey,StudioError,validId,str} from '@/lib/studio-server';
import {googleCredential,renderGoogleImage} from '@/lib/gemini-server';
import {releaseCredits,reserveCredits,settleCredits} from '@/lib/credits/charge';
import {googleImageCost} from '@/lib/credits/words';
import {maskEditModel,MASK_EDIT_UNAVAILABLE} from '@/lib/image-models';
import {googleAreaInputs,googleAreaPrompt,normalizeGoogleArea,maskEditFailure} from '@/lib/google-area-edit';
import {database} from '@/lib/film-server';
import {publicImage,type ImageRow} from '@/lib/image-server';
import {imageDimensions} from '@/lib/image-dimensions';
import {areaSize,areaRenderSize,readPng,selectionMask,compositeArea,edgeBlend,featherSelection,contentAwareMatte,cropSelection,cropWorkingImage,areaIntent,resolveAreaIntent} from '@/lib/area-edit';
import {encode} from 'fast-png';
import {textureFill} from '@/lib/texture-fill';
import type {Visual} from '@/lib/studio';
import type {StudioBucket} from '@/lib/portable/storage';
import {fromVisual,indexQuietly} from '@/lib/library-index';
// Mask edit (components/area-editor.tsx): always Gemini, with the model chosen
// here (lib/image-models.ts maskEditModel), never by the person, and no provider
// or model named in anything it says (owner, 2026-12-12). A request asking for
// another provider is refused before any picture is read or anything charged.
export async function POST(request:Request){let record:Visual|undefined,store:StudioBucket|undefined,recordKey='',reserved=false;
 try{
  const ctx=await context(request,true);store=bucket(ctx.BUCKET);
  if(request.headers.get('origin')!==new URL(request.url).origin)throw new StudioError('Start the edit from your studio.',403);
  const max=45_000_000;if(Number(request.headers.get('content-length')||0)>max)throw new StudioError('The edit files are too large.',413);
  const form=await readStudioForm(request,ctx,max);
  const id=form.get('id'),parentId=form.get('parentId'),instruction=str(form.get('instruction'),1500);
  if(!validId(id)||!validId(parentId))throw new StudioError('Choose a saved visual.');if(instruction.length<3)throw new StudioError('Describe the change for the selected area.');
  const asked=form.get('provider');if(asked!==null&&asked!=='google')throw new StudioError('Mask edit has changed. Refresh the page and try again.');
  const saved=await store.get(ctx.prefix+'visuals/'+parentId+'.json');let parent:Visual|null=saved?await saved.json<Visual>():null;
  if(!parent){const row=await database(ctx).prepare('SELECT * FROM image_jobs WHERE id=? AND owner=?').bind(parentId,ctx.prefix).first<ImageRow>();if(row)parent=publicImage(row)}
  const original=await store.get(imageKey(ctx.prefix,parentId));if(!parent||parent.status!=='ready'||!original)throw new StudioError('The original visual is unavailable.',404);
  const originalBytes=new Uint8Array(await original.arrayBuffer());let dimensions,work,mask:Uint8Array;
  const fileBytes=async(name:string,limit:number)=>{const f=form.get(name);if(!(f instanceof File)||!f.size||f.size>limit)throw new StudioError('Invalid '+name+' image.');return new Uint8Array(await f.arrayBuffer())};
  let base=originalBytes;let working:Uint8Array=await fileBytes('working',12_000_000);const maskBytes=await fileBytes('selection',10_000_000);
  try{dimensions=imageDimensions(originalBytes);work=areaSize(dimensions.width,dimensions.height);if(dimensions.type!=='image/png'||originalBytes[24]!==8||![0,2,4,6].includes(originalBytes[25])){base=await fileBytes('normalized',30_000_000);const d=imageDimensions(base);if(d.width!==dimensions.width||d.height!==dimensions.height)throw new Error('The edit image dimensions changed.')}const w=readPng(working,2048*2048);if(w.width!==work.width||w.height!==work.height)throw new Error('The working image dimensions changed.');mask=selectionMask(maskBytes,dimensions.width,dimensions.height)}catch(e){throw new StudioError((e as Error).message)}
  const reference=form.get('reference');const savedReferenceId=form.get('referenceId');let referenceBytes:Uint8Array|undefined,referenceType='';if(savedReferenceId){if(!referenceIdValid(savedReferenceId))throw new StudioError('Choose a valid area reference.');const asset=await store.get(imageKey(ctx.prefix,savedReferenceId));if(!asset||asset.size>8_000_000)throw new StudioError('The area reference is unavailable.');referenceBytes=new Uint8Array(await asset.arrayBuffer());referenceType=imageDimensions(referenceBytes).type;}if(reference instanceof File&&reference.size){if(reference.size>8_000_000)throw new StudioError('Choose a reference under 8 MB.');referenceBytes=new Uint8Array(await reference.arrayBuffer());try{referenceType=imageDimensions(referenceBytes).type}catch{throw new StudioError('Choose a PNG, JPEG or WebP reference.')}}
  let blending:number;try{blending=edgeBlend(form.get('edgeBlending'))}catch(e){throw new StudioError((e as Error).message)}
  const awareValue=form.get('contentAware');if(awareValue!==null&&awareValue!=='true'&&awareValue!=='false')throw new StudioError('Choose a supported repair setting.');
  let contentAware=awareValue==='true';let intent;try{intent=resolveAreaIntent(areaIntent(form.get('intent')),instruction)}catch(e){throw new StudioError((e as Error).message)}
  if(intent==='add')requireFeature(ctx,'studio.object_select');
  if(intent==='add')contentAware=true;
  const matte=contentAware?contentAwareMatte(mask,dimensions.width,dimensions.height,blending):featherSelection(mask,dimensions.width,dimensions.height,blending);
  const generationMatte=contentAware?contentAwareMatte(matte,dimensions.width,dimensions.height,32):mask;
  const region=contentAware?{x:0,y:0,width:dimensions.width,height:dimensions.height}:undefined;
  let editMask=mask,maskWidth=dimensions.width,maskHeight=dimensions.height;
  if(region){work=areaRenderSize(region.width,region.height);working=cropWorkingImage(base,region,work);editMask=cropSelection(generationMatte,dimensions.width,region);maskWidth=region.width;maskHeight=region.height}
  else if(work.width*work.height<1024*1024){work=areaRenderSize(dimensions.width,dimensions.height);working=cropWorkingImage(base,{x:0,y:0,width:dimensions.width,height:dimensions.height},work)}
  let cred:{key:string;own:boolean;models?:string[]};try{cred=await googleCredential(ctx)}catch(e){if(e instanceof StudioError)throw new StudioError(MASK_EDIT_UNAVAILABLE+' Nothing was charged.',503);throw e}
  const key=cred.key,model=maskEditModel(cred.own?cred.models:undefined);if(!key)throw new StudioError(MASK_EDIT_UNAVAILABLE+' Nothing was charged.',503);
  const googleInput=googleAreaInputs(working,editMask,maskWidth,maskHeight,work);
  const prompt=googleAreaPrompt(instruction,!!referenceBytes,intent,contentAware),maskId=crypto.randomUUID(),referenceId=referenceBytes?(typeof savedReferenceId==='string'?savedReferenceId:crypto.randomUUID()):undefined;
  record={...parent,id,title:parent.title+' · mask edit',src:'/api/assets/'+id,status:'pending',createdAt:new Date().toISOString(),provider:'google',model,prompt,smartReview:undefined,smartPlanId:undefined,smartPriority:undefined,smartTest:undefined,error:undefined,upscale:undefined,credits:undefined,jobStatus:undefined,revision:undefined,pricingDescription:undefined,areaEdit:{parentId,parentSrc:parent.src,maskId,referenceId,instruction,contentAware,intent,method:contentAware?'scene-fill':'masked-edit',region,edgeBlending:blending,renderWidth:work.width,renderHeight:work.height}};
  // Credits first: a refusal leaves no pending visual behind.
  const hold=await reserveCredits(ctx,{tool:intent==='add'?'studio.object_select':'studio.area_edit',action:intent==='add'?'Add object':'Mask edit',provider:'google',own:cred.own,cost:googleImageCost(model,'2048x1152')});
  recordKey=ctx.prefix+'visuals/'+id+'.json';reserved=!!await store.put(recordKey,JSON.stringify(record),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}}).catch(e=>{void releaseCredits(ctx,hold);throw e});if(!reserved){await releaseCredits(ctx,hold);throw new StudioError('This edit has already been submitted. Refresh saved visuals before retrying.',409)}
  await store.put(imageKey(ctx.prefix,maskId),maskBytes,{httpMetadata:{contentType:'image/png'}});if(referenceBytes&&referenceId&&!savedReferenceId)await store.put(imageKey(ctx.prefix,referenceId),referenceBytes,{httpMetadata:{contentType:referenceType}});
  let candidate:Uint8Array;
  try{
   const inputs=[...googleInput.images];if(referenceBytes)inputs.push({bytes:referenceBytes,type:referenceType});
   const rendered=await renderGoogleImage(key,model,'2048x1152',prompt,inputs,googleInput.aspectRatio);
   try{candidate=normalizeGoogleArea(rendered.bytes,googleInput.frame,googleInput.region,work)}catch(e){throw new StudioError((e as Error).message,502)}
  }catch(e){
   // The provider's own words stay out of the tool; the status says what kind of failure it was.
   const released=await releaseCredits(ctx,hold,e);
   if(released instanceof StudioError){console.error('Mask edit failed',JSON.stringify({status:released.status}));throw new StudioError(maskEditFailure(released.status),released.status)}
   throw released;
  }
  const credits=await settleCredits(ctx,hold);
  let composite;try{
   if(contentAware&&(intent==='remove'||intent==='repair')){
    const proposal=readPng(candidate,2048*2048);if(proposal.width!==work.width||proposal.height!==work.height)throw new Error('The image service changed the frame size. Your original is preserved.');
    const fill=textureFill(readPng(base),proposal,mask,matte);if(fill){candidate=encode(fill);record.areaEdit!.method='texture-fill'}
   }
   composite=compositeArea(base,candidate,matte,work,region,contentAware&&blending>0,contentAware&&blending>0?mask:undefined)}catch(e){throw new StudioError((e as Error).message,502)}
  await store.put(imageKey(ctx.prefix,id),composite,{httpMetadata:{contentType:'image/png'}});record={...record,status:'ready',width:dimensions.width,height:dimensions.height,size:dimensions.width+'x'+dimensions.height,credits};await store.put(recordKey,JSON.stringify(record),{httpMetadata:{contentType:'application/json'}});await indexQuietly(ctx,fromVisual(ctx.prefix,record));
  return Response.json({visual:record},{headers:{'Cache-Control':'private, no-store'}});
 }catch(e){if(reserved&&record&&store){record.status='failed';record.error=e instanceof StudioError?e.message:'The mask edit was interrupted. Check saved visuals before retrying.';await store.put(recordKey,JSON.stringify(record),{httpMetadata:{contentType:'application/json'}}).catch(()=>{})}const response=fail(e);if(!record)response.headers.set('X-Area-Edit-Not-Started','true');return response}
}
