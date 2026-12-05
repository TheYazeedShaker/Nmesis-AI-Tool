// The configurator behind one adapter (Phase 3 group 2). The admin is building
// a remote-control mode for the configurator iframe (`?mode=remote`, the
// protocol in the NMESIS repository's docs/remote-control.md, not ready yet).
// The editor talks only to this interface, which has the protocol's functions;
// today's adapter asks the configurator which view it is on (studio:state) and
// keeps that exact frame through the Studio's server (/api/frames/current). Switching to remote
// control later is a new adapter, with no editor changes.

export type ConfiguratorChoice={id:string;name:string;/** A colour's swatch, from the configurator. */swatch?:string};
export type ConfiguratorOptions={
 colours:ConfiguratorChoice[];
 trims:ConfiguratorChoice[];
 views:ConfiguratorChoice[];
 /** Frames of a 360° turn (0 when the configurator has none). */
 frames:number;
};
export type ConfiguratorState={colour?:string;trim?:string;view?:string;frame?:number};
/** The configurator's exact frame, already kept in the person's storage like an upload (/api/assets/<id>). */
export type Capture={id:string;url:string;width:number;height:number;/** "Exterior · frame 12 of 81" */view:string;/** trim · colour · lighting */finish:string;state:ConfiguratorState;
 /** The frame's reference (which car, trim, colour, lighting, view and frame): its file may expire, and this takes it again (restoreFrames). */frame?:import('@/lib/frame-store').UsedFrame;
 /** The configurator's state when this was taken, as sameState() compares it: the same key, the same view. */stateKey?:string};

export interface ConfiguratorAdapter{
 /** What this car offers. Empty lists when the configurator cannot say (today's iframe). */
 getOptions():Promise<ConfiguratorOptions>;
 setColour(id:string):Promise<void>;
 setTrim(id:string):Promise<void>;
 setView(id:string):Promise<void>;
 setFrame(frame:number):Promise<void>;
 /** The configurator's exact frame of the view shown now, kept in storage. Throws a plain sentence when it can't (never a screenshot). */
 capture():Promise<Capture>;
 /** Whether the configurator still shows the view a capture was taken of (its stateKey). Asks the configurator as capture() does; takes and counts nothing. */
 sameState?(key:string):Promise<boolean>;
 /** Whether the person sets colour, trim and view inside the configurator itself (today) or the editor does (remote control). */
 readonly controlsInEditor:boolean;
 dispose():void;
}

// Nothing a person types is sent to the configurator: ids come only from
// getOptions(), and the adapter checks them against it.
export const knownChoice=(list:ConfiguratorChoice[],id:string)=>list.some(c=>c.id===id);
