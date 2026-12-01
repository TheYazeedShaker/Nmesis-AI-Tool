// The editor's side of the soft lock (lib/editor/presence.ts), kept apart from
// React so it can be tested on a fake page. It talks to the Studio only when
// something happens, never on a timer: on opening (POST {editing:false}, then
// {editing:true} if nobody else is editing), on "Edit anyway" (POST
// {editing:true}), and on leaving (DELETE, once: the page goes or the editor
// closes). A page brought back from the browser's back/forward cache says it is
// here again, as an opening. The Studio forgets a row 30 min after its last
// write, and a successful Save renews it, so nothing else needs to be sent.

export type Presence={name:string;editing:boolean};
export type PresenceState={checked:boolean;others:Presence[];editing:boolean;forced:boolean};
type PageEvents={
 addEventListener(type:'pagehide'|'pageshow',fn:(e:{persisted?:boolean})=>void):void;
 removeEventListener(type:'pagehide'|'pageshow',fn:(e:{persisted?:boolean})=>void):void;
};
export type PresenceDeps={
 /** POST {editing}: who else is here, or null when it failed (already reported). */
 say:(editing:boolean)=>Promise<Presence[]|null>;
 /** DELETE, made to outlive the page. */
 leave:()=>void;
 page:PageEvents;
 onChange:(state:PresenceState)=>void;
};

export class PresenceSession{
 private state:PresenceState={checked:false,others:[],editing:false,forced:false};
 private live=true;private here=false;
 private deps:PresenceDeps;
 constructor(deps:PresenceDeps){
  this.deps=deps;
  deps.page.addEventListener('pagehide',this.onHide);
  deps.page.addEventListener('pageshow',this.onShow);
  void this.arrive();
 }
 get current(){return this.state}
 private set(next:Partial<PresenceState>){this.state={...this.state,...next};if(this.live)this.deps.onChange(this.state)}
 /** Opening: here, not editing yet; if nobody else is editing, start editing at once. */
 private async arrive(){
  this.here=true;
  const others=await this.deps.say(false);
  if(!this.live)return;
  const busy=(others||[]).some(o=>o.editing);
  this.set({checked:true,others:others||[],editing:!busy});
  if(!busy)this.tell(true);
 }
 private tell(editing:boolean){void this.deps.say(editing).then(o=>{if(this.live&&o)this.set({others:o})})}
 /** "Edit anyway": this person edits too (the others keep their own copy until they save). */
 editAnyway(){this.set({editing:true,forced:true});this.tell(true)}
 private onHide=()=>{this.depart()};
 /** Back from the back/forward cache: here again, as it was (one POST). */
 private onShow=(e:{persisted?:boolean})=>{if(e.persisted&&this.live&&!this.here){this.here=true;this.tell(this.state.editing)}};
 private depart(){if(!this.here)return;this.here=false;this.deps.leave()}
 /** The editor closed (unmount): leave once, and stop listening. */
 close(){
  this.depart();this.live=false;
  this.deps.page.removeEventListener('pagehide',this.onHide);
  this.deps.page.removeEventListener('pageshow',this.onShow);
 }
}
