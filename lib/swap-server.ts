import {StudioError,validId} from './studio-server';
import {notDeleted,trashReady} from './trash-ready';
import {database,type FilmContext} from './film-server';
// Car swap rows. Swaps have no video engine since Higgsfield was removed;
// saved swaps stay readable, deletable and restorable.
export type SwapRow={id:string;owner:string;payer:string;status:string;data:string;provider_id:string|null;status_url:string|null;cancel_url:string|null;result_key:string|null;estimate:number;credits:number;hold_id:string|null;reserved_day:string|null;created_at:number;updated_at:number;lock_until:number;error:string|null};
export async function swapRow(ctx:FilmContext,id:string,read=false){if(!validId(id))throw new StudioError('Swap not found.',404);const db=database(ctx),row=await db.prepare(read?'SELECT * FROM swap_jobs WHERE id=? AND org_id=?':'SELECT * FROM swap_jobs WHERE id=? AND owner=?'+notDeleted(await trashReady(db))).bind(id,read?ctx.org:ctx.prefix).first<SwapRow>();if(!row)throw new StudioError('Swap not found.',404);return row}
