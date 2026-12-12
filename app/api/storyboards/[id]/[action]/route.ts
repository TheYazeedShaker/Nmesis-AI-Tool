export const runtime='nodejs';
export const maxDuration=300;
import {restoreItem} from '@/lib/trash';
import {context,fail,readJson,StudioError} from '@/lib/studio-server';
import {withBoard,planStory,generateFrame} from '@/lib/storyboard-server';
import {filmRow} from '@/lib/film-server';
// Stories have no video engine (Higgsfield was removed): plan and images only.
export async function POST(request:Request,{params}:{params:Promise<{id:string;action:string}>}){try{const ctx=await context(request,true),{id,action}=await params;if(action==='restore')return Response.json(await restoreItem(ctx,'storyboards',id));const d=await readJson(request);
 const board=await withBoard(ctx,id,d.revision,async(b,save)=>{
 if(action==='plan'){if(d.approved!==true)throw new StudioError('Approve the AI planning request first.');await planStory(ctx,b,d.count===12?12:6);await save(b);return}
 const s=b.shots.find(x=>x.id===d.shotId);if(!s)throw new StudioError('Choose a storyboard shot.');
 if(action==='image'){if(s.filmId){const f=await filmRow(ctx,s.filmId);if(['queued','in_progress','archiving','unknown','submitting'].includes(f.status))throw new StudioError('Resolve the current video render before generating a new image.',409)}if(d.approved!==true)throw new StudioError('Approve this image generation first.');await generateFrame(ctx,b,s,save,d.requestId);return}
 throw new StudioError('Unknown story action.',404);
 });return Response.json({board})}catch(e){return fail(e)}}
