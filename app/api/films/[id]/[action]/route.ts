export const runtime='nodejs';
export const maxDuration=300;
import {restoreItem} from '@/lib/trash';
import {context,fail,StudioError} from '@/lib/studio-server';
// Films have no video engine (Higgsfield was removed): only a deleted film can be restored.
export async function POST(request:Request,{params}:{params:Promise<{id:string;action:string}>}){try{const ctx=await context(request,true),{id,action}=await params;if(action==='restore')return Response.json(await restoreItem(ctx,'films',id));throw new StudioError('Unknown film action.',404)}catch(e){return fail(e)}}
