export const runtime='nodejs';
export const maxDuration=300;
import {restoreItem} from '@/lib/trash';
import {context,fail,StudioError} from '@/lib/studio-server';
// Car swaps have no video engine (Higgsfield was removed): only a deleted swap can be restored.
export async function POST(request:Request,{params}:{params:Promise<{id:string;action:string}>}){try{const ctx=await context(request,true),{id,action}=await params;if(action==='restore')return Response.json(await restoreItem(ctx,'swaps',id));throw new StudioError('Unknown swap action.',404)}catch(e){return fail(e)}}
