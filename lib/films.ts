// The page's words for a job error (lib/client-text.ts; read through globalThis so
// this file keeps no imports).
const clientText=(text:string|null|undefined)=>{const fn=(globalThis as Record<string,unknown>).__studioClientText as ((t:string)=>string)|undefined;return text&&fn?fn(text):text};
export const VIDEO_MODEL='kling-video/v3.0/std/image-to-video';
export const KLING_4_IMAGE_MODEL='kling-video/v4.0/image-to-video';
export const SEEDANCE_IMAGE_MODEL='bytedance/seedance-2.5/image-to-video';
export const SEEDANCE_REFERENCE_MODEL='bytedance/seedance-2.5/reference-to-video';
export const FILM_MODELS=[
 {id:KLING_4_IMAGE_MODEL,label:'Kling 4.0',description:'Single-shot animation from your image',launch:false,reference:false,sound:false},
 {id:VIDEO_MODEL,label:'Kling 3.0 · Standard',description:'Balanced cinematic motion',launch:true,reference:false,sound:true},
 {id:'kling-video/v3.0/pro/image-to-video',label:'Kling 3.0 · Pro',description:'Higher-fidelity motion',launch:true,reference:false,sound:true},
 {id:'kling-video/v3.0/4k/image-to-video',label:'Kling 3.0 · 4K',description:'4K original film',launch:true,reference:false,sound:true},
 {id:'kling-video/v3.0-turbo/image-to-video',label:'Kling 3.0 · Turbo',description:'Quick single-shot animation',launch:false,reference:false,sound:false},
 {id:SEEDANCE_IMAGE_MODEL,label:'Seedance 2.5 · Image',description:'Animate the chosen frame',launch:false,reference:false,sound:true},
 {id:'bytedance/seedance-2.0/image-to-video',label:'Seedance 2.0 · Image',description:'Animate the chosen frame',launch:false,reference:false,sound:true},
 {id:'pixverse/v6/image-to-video',label:'PixVerse V6',description:'Expressive single-shot motion',launch:false,reference:false,sound:true},
 {id:SEEDANCE_REFERENCE_MODEL,label:'Seedance 2.5 · Reference',description:'Create a new scene from your car and prompt',launch:false,reference:true,sound:true},
 {id:'bytedance/seedance-2.0/reference-to-video',label:'Seedance 2.0 · Reference',description:'Create a new scene from your car and prompt',launch:false,reference:true,sound:true},
] as const;
export type FilmModelId=(typeof FILM_MODELS)[number]['id'];
export function filmModel(d:Pick<FilmDraft,'model'>):FilmModelId{return d.model??VIDEO_MODEL}
export function filmModelInfo(d:Pick<FilmDraft,'model'>){return FILM_MODELS.find(m=>m.id===filmModel(d))??FILM_MODELS.find(m=>m.id===VIDEO_MODEL)!}
export type FilmMode='launch'|'animate'|'reference';
export type FilmShot={title:string;direction:string};
export type FilmDraft={title:string;vehicle:string;sourceId:string;mode:FilmMode;model?:FilmModelId;creativePrompt?:string;vehicleMotion?:'stationary'|'driving';style:'hero'|'living'|'interior';sound:boolean;shots:FilmShot[];brand:string;tagline:string;quoteAt?:number;inputUrl?:string;body?:Record<string,unknown>;credentialFingerprint?:string};
export type Film={id:string;status:string;data:FilmDraft;credits:number;createdAt:number;revision:number;error?:string;videoUrl?:string};
export const MOTIONS={hero:{name:'Hero reveal',description:'A restrained camera move. Light travels gently across the car.',shots:[{title:'The introduction',direction:'Begin with the approved composition. Very slow camera push toward the stationary vehicle. Preserve the complete car or cabin in frame.'},{title:'The atmosphere',direction:'Cut to a slightly tighter composition from the same viewing direction. Subtle movement in the environment and natural reflections. The vehicle remains still.'},{title:'The signature',direction:'Return to a clean hero composition with a gentle camera pull back. Settle into a still, balanced closing frame.'}]},living:{name:'Living photograph',description:'A still car, with life in the light and surroundings.',shots:[{title:'A quiet arrival',direction:'Hold the approved camera angle. The vehicle is perfectly still. Only clouds, distant atmosphere and ambient light move subtly.'},{title:'Light & material',direction:'A restrained editorial cut closer along the same viewing angle. Natural light shifts gently over paint, glass and materials.'},{title:'A lasting impression',direction:'A quiet wide composition matching the source. Let the environment move softly, then settle into a still ending.'}]},interior:{name:'Interior experience',description:'Gentle cabin movement with attention to materials.',shots:[{title:'Welcome inside',direction:'Begin with the approved cabin view. A very gentle camera push, keeping the dashboard and seat geometry consistent.'},{title:'Tactile detail',direction:'Move slightly closer toward a visible material detail. Preserve stitching, controls, seat shape and screen content. Do not invent unseen parts.'},{title:'Space to breathe',direction:'Return to the full approved interior view. Natural light and the window scenery remain coherent. Finish with a calm, held composition.'}]}} as const;
export const filmDuration=(d:Pick<FilmDraft,'mode'>)=>d.mode==='launch'?15:5;
export function draftFor(sourceId:string,title:string,vehicle:string,style:FilmDraft['style']='hero'):FilmDraft{return{sourceId,title:title+' · launch film',vehicle,mode:'launch',model:VIDEO_MODEL,style,sound:true,shots:MOTIONS[style].shots.map(x=>({...x})),brand:vehicle,tagline:''}}
export function validateDraft(value:unknown,sourceId:string):FilmDraft{
 const d=value as FilmDraft;if(!d||typeof d!=='object'||!['launch','animate','reference'].includes(d.mode)||!Object.hasOwn(MOTIONS,d.style)||typeof d.sound!=='boolean')throw new Error('Choose a film workflow and motion direction.');
 const model=FILM_MODELS.find(m=>m.id===(d.model??VIDEO_MODEL));if(!model)throw new Error('Choose a supported video model.');
 if(d.mode==='launch'&&!model.launch)throw new Error('This model supports Animate image only. Choose a Kling 3.0 model for a three-shot film.');
 if(d.mode==='reference'&&!model.reference)throw new Error('Choose Seedance Reference for a video directed by text.');
 if(d.mode==='animate'&&model.reference)throw new Error('Choose an image-to-video model for Animate image.');
 if(d.sound&&!model.sound)throw new Error('This model does not generate sound. Turn cinematic sound off.');
 if(d.vehicleMotion!==undefined&&!['stationary','driving'].includes(d.vehicleMotion))throw new Error('Choose stationary or driving vehicle motion.');
 if(d.vehicleMotion==='driving'&&d.mode!=='animate')throw new Error('Driving motion requires Animate image.');
 const clean=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';
 const creativePrompt=clean(d.creativePrompt,2000);if(d.mode==='reference'&&creativePrompt.length<12)throw new Error('Describe the video you want in at least a short sentence.');
 if(!Array.isArray(d.shots)||d.shots.length!==3||d.shots.some(s=>!s||clean(s.direction,700).length<8))throw new Error('Give each of the three shots a short direction.');
 return {sourceId,title:clean(d.title,100)||'Launch film',vehicle:clean(d.vehicle,100)||'Selected vehicle',mode:d.mode,model:model.id,creativePrompt,...(d.vehicleMotion?{vehicleMotion:d.vehicleMotion}:{}),style:d.style,sound:d.sound,shots:d.shots.map(s=>({title:clean(s.title,60)||'Shot',direction:clean(s.direction,700)})),brand:clean(d.brand,60),tagline:clean(d.tagline,100)};
}
export function publicFilm(row:any):Film{const d=JSON.parse(row.data) as FilmDraft;const {inputUrl,body,quoteAt,credentialFingerprint,...safe}=d;void inputUrl;void body;void quoteAt;void credentialFingerprint;return{id:row.id,status:row.status,data:safe,credits:Number(row.credits)||0,createdAt:row.created_at,revision:row.updated_at,error:clientText(row.error)||undefined,videoUrl:row.result_key?'/api/films/'+row.id+'/video':undefined}}
