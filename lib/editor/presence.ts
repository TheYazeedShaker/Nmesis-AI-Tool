import {database,type FilmContext} from '../film-server';
import {designsReady} from '../trash-ready';
// The editor's soft lock (migration 0012, studio.design_presence). One person
// edits a design at a time; anyone else who opens it sees "Being edited by
// <name>" and opens it read only, with "Edit anyway". There is no live
// co-editing (owner, 2026-11-21). The editor says it is here when it opens (and
// on "Edit anyway") and leaves when it closes; there is no heartbeat. A row
// expires PRESENCE_TTL_MS (30 min) after its last write (seen_at), so a tab that
// never said goodbye stops counting by itself; a successful Save of the design
// renews the saver's row (renew). The name is the person's own display name
// from their sign-in profile, as the server knows it (never their email
// address, never what the request says).

export const PRESENCE_TTL_MS=30*60_000;
export const SOMEONE='A teammate';
export type Present={name:string;editing:boolean};
type Row={person:string;name:string;editing:number;seen_at:number};

/** The name others see: the person's own display name, or a neutral word. */
export function displayName(ctx:Pick<FilmContext,'account'>){
 const name=(ctx.account.user.name||'').replace(/\s+/g,' ').trim();
 return name&&!name.includes('@')?name.slice(0,80):SOMEONE;
}

/** Everyone else with this design open and not expired (one entry each), editors first. */
export async function othersOn(ctx:FilmContext,designId:string,now=Date.now()):Promise<{ready:boolean;others:Present[]}>{
 const db=database(ctx);
 if(!await designsReady(db))return {ready:false,others:[]};
 const rows=(await db.prepare('SELECT person,name,editing,seen_at FROM design_presence WHERE org_id=? AND design_id=? AND person<>? AND seen_at>? ORDER BY editing DESC, seen_at DESC LIMIT 20').bind(ctx.org,designId,ctx.prefix,now-PRESENCE_TTL_MS).all<Row>()).results;
 return {ready:true,others:rows.map(r=>({name:r.name||SOMEONE,editing:Number(r.editing)===1}))};
}

/** This person has the design open (editing or only looking); answers who else has. */
export async function beat(ctx:FilmContext,designId:string,editing:boolean,now=Date.now()){
 const db=database(ctx);
 if(!await designsReady(db))return {ready:false,others:[] as Present[]};
 await db.prepare('INSERT INTO design_presence(org_id,design_id,person,name,editing,seen_at) VALUES(?,?,?,?,?,?) ON CONFLICT(environment,org_id,design_id,person) DO UPDATE SET name=excluded.name,editing=excluded.editing,seen_at=excluded.seen_at')
  .bind(ctx.org,designId,ctx.prefix,displayName(ctx),editing?1:0,now).run();
 return othersOn(ctx,designId,now);
}

/** This person closed the design. */
export async function leave(ctx:FilmContext,designId:string){
 const db=database(ctx);
 if(!await designsReady(db))return false;
 await db.prepare('DELETE FROM design_presence WHERE org_id=? AND design_id=? AND person=?').bind(ctx.org,designId,ctx.prefix).run();
 return true;
}

/** A save of the design succeeded: the saver is still here, so their row (if any) lives another 30 min. Never creates one. */
export async function renew(ctx:FilmContext,designId:string,now=Date.now()){
 const db=database(ctx);
 if(!await designsReady(db))return false;
 await db.prepare('UPDATE design_presence SET seen_at=? WHERE org_id=? AND design_id=? AND person=?').bind(now,ctx.org,designId,ctx.prefix).run();
 return true;
}

/** Signing out: this person has no design open any more, in the company they are in. */
export async function leaveAll(ctx:FilmContext){
 const db=database(ctx);
 if(!await designsReady(db))return false;
 await db.prepare('DELETE FROM design_presence WHERE org_id=? AND person=?').bind(ctx.org,ctx.prefix).run();
 return true;
}
