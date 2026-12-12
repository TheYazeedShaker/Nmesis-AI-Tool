import {context,StudioError,validId} from './studio-server';
import {notDeleted,trashReady} from './trash-ready';
import {syncWork} from './library-sync';
// Film rows: storage, reading and locking. Films have no video engine since
// Higgsfield was removed; saved films stay readable, deletable and restorable.
export type FilmContext=Awaited<ReturnType<typeof context>>;
export type FilmRow={id:string;owner:string;payer:string;status:string;data:string;provider_id:string|null;status_url:string|null;cancel_url:string|null;result_key:string|null;estimate:number;credits:number;hold_id:string|null;reserved_day:string|null;created_at:number;updated_at:number;lock_until:number;error:string|null};
export function database(ctx:FilmContext){if(!ctx.DB)throw new StudioError('Film storage is not connected yet.',503);return ctx.DB}
// `read`: anyone in the company may look; otherwise only its creator may act on it.
export async function filmRow(ctx:FilmContext,id:string,read=false){if(!validId(id))throw new StudioError('Film not found.',404);const db=database(ctx),row=await db.prepare(read?'SELECT * FROM films WHERE id=? AND org_id=?':'SELECT * FROM films WHERE id=? AND owner=?'+notDeleted(await trashReady(db))).bind(id,read?ctx.org:ctx.prefix).first<FilmRow>();if(!row)throw new StudioError('Film not found.',404);return row}
export async function withFilmLock(ctx:FilmContext,id:string,fn:(row:FilmRow)=>Promise<void>){const db=database(ctx),now=Date.now();await filmRow(ctx,id);const lock=await db.prepare('UPDATE films SET lock_until=? WHERE id=? AND owner=? AND lock_until<?').bind(now+150000,id,ctx.prefix,now).run();if(!lock.meta.changes)throw new StudioError('This film is being updated. Wait a moment, then refresh.',409);try{await fn(await filmRow(ctx,id));const out=await filmRow(ctx,id);await syncWork(ctx,'film',id);return out}finally{await db.prepare('UPDATE films SET lock_until=0 WHERE id=? AND owner=?').bind(id,ctx.prefix).run()}}
