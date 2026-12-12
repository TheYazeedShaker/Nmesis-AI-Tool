'use client';
import * as React from 'react';
import Link from 'next/link';
import type {Folder} from './items';

// A folder drawn as a folder (owner item 3), shared by the Projects page, a folder's sub-folders and the
// top of the library (owner, 2026-12-12: folders have to be seen where the work is, not only as names in
// the side list). Styles: app/workspace.css .workspace-folder*.

/** One picture standing in a folder, on its paper; a picture that doesn't load leaves the plain paper. */
function FolderPaper({src,slot}:{src:string|null;slot:number}){
 const [failed,setFailed]=React.useState(false);
 return <span className="workspace-folder-paper" data-slot={slot}>
  {/* eslint-disable-next-line @next/next/no-img-element -- private media on signed URLs */}
  {src&&!failed&&<img src={src} alt="" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>}
 </span>;
}

/**
 * A folder drawn as one (owner item 3): its back with the tab, up to three of its newest pictures
 * standing in it (the newest in front), and its front. Work with no picture yet (a film, a story)
 * shows a plain sheet; an empty folder is the folder alone. Decorative: the link's words name it.
 */
export function FolderArt({covers,count}:{covers:string[];count:number}){
 const papers:(string|null)[]=covers.length?covers.slice(0,3):count>0?[null]:[];
 return <span className="workspace-folder-art" data-papers={papers.length} aria-hidden="true">
  <svg className="workspace-folder-back" viewBox="0 0 160 120" preserveAspectRatio="none" focusable="false"><path d="M0 12Q0 4 8 4H50Q55 4 58 8L61 12Q64 16 69 16H152Q160 16 160 24V112Q160 120 152 120H8Q0 120 0 112Z"/></svg>
  {/* Back to front: the newest is drawn last, in front of the others. */}
  {papers.map((src,slot)=>({src,slot})).reverse().map(p=><FolderPaper key={`${p.slot}:${p.src??''}`} src={p.src} slot={p.slot}/>)}
  <svg className="workspace-folder-front" viewBox="0 0 160 120" preserveAspectRatio="none" focusable="false"><path d="M0 60Q0 52 8 52H152Q160 52 160 60V112Q160 120 152 120H8Q0 120 0 112Z"/><path className="workspace-folder-shine" d="M8 52.5H152"/></svg>
 </span>;
}

const countWords=(folder:Folder,subs:number)=>`${folder.count.toLocaleString('en-US')} ${folder.count===1?'item':'items'}${subs?` · ${subs} ${subs===1?'folder':'folders'}`:''}`;

/** The folder's drawing, name and count, as one link to the folder. */
export function FolderLink({folder,subs}:{folder:Folder;subs:number}){
 const words=countWords(folder,subs);
 return <Link className="workspace-folder-link" href={`/projects/${folder.id}`}>
  <FolderArt covers={folder.covers} count={folder.count}/>
  <span className="workspace-folder-meta"><span className="ds-tile-name ds-truncate" title={folder.name}>{folder.name}</span>
   <span className="ds-tile-sub ds-truncate" title={words}>{words}</span></span>
 </Link>;
}

/** A row of folders to open, with no menu: the library's top and a folder's sub-folders. */
export function FolderTiles({folders,all,label}:{folders:Folder[];all:Folder[];label:string}){
 return <div className="workspace-folders" role="list" aria-label={label}>
  {folders.map(f=><div key={f.id} className="workspace-folder" role="listitem"><FolderLink folder={f} subs={all.filter(s=>s.parentId===f.id).length}/></div>)}
 </div>;
}
