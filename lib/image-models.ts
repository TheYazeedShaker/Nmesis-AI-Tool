// Keep the established model as the default; new models are explicit choices.
export const OPENAI_IMAGE_MODEL='gpt-image-2.5-sunburst';
export const OPENAI_IMAGE_MODELS=[
 {id:OPENAI_IMAGE_MODEL,label:'Sunburst 2.5 · Original',description:'Your existing OpenAI generation and editing workflow.'},
 {id:'gpt-image-2.6-sunburst',label:'Sunburst 2.6 · Detail',description:'For detailed visuals and precise edits. Supports masks and drawn regions.'},
 {id:'gpt-image-2.6-flare',label:'Flare 2.6 · Fast',description:'For faster visual iterations and area edits. Supports masks and drawn regions.'},
] as const;
export function openaiImageModel(value:unknown=OPENAI_IMAGE_MODEL){
 const model=OPENAI_IMAGE_MODELS.find(m=>m.id===value);
 if(!model)throw new Error('Choose a supported OpenAI image model.');
 return model;
}
export function supportsDrawnRegion(model:string){return model==='gpt-image-2.6-sunburst'||model==='gpt-image-2.6-flare'}
export const GEMINI_IMAGE_MODELS = [
  {id:'gemini-3-pro-image',label:'Nano Banana Pro',description:'Recommended for precise car details and complex reference edits.'},
  {id:'gemini-nano-banana-2.1',label:'Nano Banana 2.1',description:'Faster creative exploration and reference-based variations.'},
] as const;
// Mask edit always uses Gemini, with the model chosen here, never by the person
// (owner, 2026-12-12): the recommended one, or the first a company's own key can use.
export const MASK_EDIT_MODEL:string=GEMINI_IMAGE_MODELS[0].id;
export const MASK_EDIT_UNAVAILABLE='Mask edit isn’t available on this Studio yet.';
export function maskEditModel(available?:readonly string[]|null):string{
  return GEMINI_IMAGE_MODELS.find(m=>!available?.length||available.includes(m.id))?.id??MASK_EDIT_MODEL;
}
export function geminiImageModel(value:unknown){
  const model=GEMINI_IMAGE_MODELS.find(m=>m.id===value);
  if(!model)throw new Error('Choose Nano Banana Pro or Nano Banana 2.1.');
  return model;
}
export function geminiSize(value:unknown){
  if(value==='1024x576')return '1K';
  if(value==='2048x1152')return '2K';
  if(value==='3840x2160')return '4K';
  throw new Error('Choose 1K, 2K or 4K for Nano Banana.');
}
export type GoogleConnectionStatus={connected:boolean;keySetup:boolean;sponsored?:boolean;models:string[];checkedAt?:string;nmesis?:boolean;ownKeys?:boolean;available?:boolean};

export type ImageProvider='openai'|'google';
export const OPENAI_IMAGE_SIZES=['1536x864','2048x1152','3840x2160'] as const;
export function imageSettings(provider:unknown,size:unknown,model?:unknown){
 if(provider==='google'){const info=geminiImageModel(model);geminiSize(size);return {provider:'google' as ImageProvider,size:size as string,model:info.id}}
 if(provider!==undefined&&provider!=='openai')throw new Error('Choose OpenAI or Google.');
 const value=typeof size==='string'?size:'2048x1152';
 if(!OPENAI_IMAGE_SIZES.includes(value as never))throw new Error('Choose Preview, 2K or 4K.');
 return {provider:'openai' as ImageProvider,size:value,model:openaiImageModel(model).id};
}

// Studio attachment cap leaves room for the product, inspiration and base visual.
export const MAX_REFINEMENT_REFERENCES=6;
export function refinementReferences(value:unknown,hasParent:boolean):string[]{
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.some(id=>typeof id!=='string'||!/^[a-z0-9-]{8,80}$/.test(id)))throw new Error('Choose valid refinement reference images.');
 if(value.length&&!hasParent)throw new Error('Open a saved visual before adding refinement references.');
 if(value.length>MAX_REFINEMENT_REFERENCES)throw new Error(`Use up to ${MAX_REFINEMENT_REFERENCES} refinement references.`);
 if(new Set(value).size!==value.length)throw new Error('Remove duplicate refinement references.');
 return value;
}
