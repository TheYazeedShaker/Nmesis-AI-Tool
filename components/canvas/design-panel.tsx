'use client';
import * as React from 'react';
import type {Draft} from 'immer';
import {AlignCenterHorizontal,AlignCenterVertical,AlignEndHorizontal,AlignEndVertical,AlignHorizontalSpaceAround,AlignStartHorizontal,AlignStartVertical,AlignVerticalSpaceAround,ArrowDown,ArrowUp,BringToFront,Copy,Eye,EyeOff,File,Group,Image as ImageIcon,Layers,Lock,LockOpen,Minus,MoreHorizontal,SendToBack,Shapes,Square,SquareDashed,Trash2,Type,Ungroup} from 'lucide-react';
import {Button} from '@/components/ds/button';
import {Select,Textarea} from '@/components/ds/field';
import {Menu,MenuItem,MenuSeparator} from '@/components/ds/menu';
import {ActionRow,ChoiceRow,InspectorRow,InspectorSection,NumberField,NumberPair,PanelHeader,PanelIconButton,SliderField,ToggleRow,type Swatch} from '@/components/ds/inspector';
import {useBrandKit} from '@/components/brand/brand-kit';
import {cleanHex} from '@/lib/brand-kit';
import {BLANK_PAGE,boundsOf,descendants,drawOrder,edit,lineHeightOf,lockedIn,opacityOf,pageIndex,pageOf,pictureKey,TEXT_MAX,TEXT_STYLES,type Align,type DrawnLayer,type EditorDoc,type Layer,type PhotoCredit,type TextLayer} from '@/lib/editor/doc';
import {fontByName,nearestWeight,weightName,weightsOf} from '@/lib/editor/fonts';
import {LOW_CONTRAST,worstContrast} from '@/lib/editor/colour';
import {ColourField} from './colour-picker';
import {FontField} from './font-picker';
import {EffectsSection} from './effects-section';
import {fitTextHeight} from './measure';

// The right panel's Design tab and its header (docs/right-panel-rules.md):
// what is selected decides which sections show, the element's own section
// first, then its effect, Position and size (folded), Opacity (rule 14).
// Nothing selected: the page and a Layers shortcut (rule 15). The header names
// the selection with Duplicate, Lock, Hide, Delete and More (rule 16). Built
// only from the shared panel pieces (components/ds/inspector.tsx). Every
// field's changes join one undo step until focus leaves it; a slider's drag is
// one step.

type Recipe=(d:Draft<EditorDoc>)=>void;
export type PanelActions={
 change:(recipe:Recipe,gesture?:string)=>boolean;
 endGesture:()=>void;
 duplicate:()=>void;remove:()=>void;group:()=>void;ungroup:()=>void;
 order:(to:'forward'|'backward'|'front'|'back')=>void;
 align:(how:Align)=>void;distribute:(axis:'x'|'y')=>void;
 typeOnCanvas:(id:string)=>void;
 /** Hides or locks every selected layer (one undo step). */flag:(flag:'hidden'|'locked',on:boolean)=>void;
 /** Renames a layer from the header (false: refused, and said). */rename:(id:string,name:string)=>boolean;
 /** The Layers tab, from the page's shortcut or More. */showLayers:()=>void;
 /** The canvas's eyedropper: the colour of the next click on it (null: cancelled). */pickFromCanvas:()=>Promise<string|null>;
 /** Whether a font (by name) is missing (couldn't load, or isn't in the catalogue). */fontMissing:(font:string)=>boolean;
 /** The family a text is drawn with now (to measure curved text). */family:(l:TextLayer)=>string;
 /** The colours behind a text (its Background effect, the page's colour or gradient, or the picture under it). */behind:(l:TextLayer)=>string[];
};
export const LAYER_KIND:Record<Layer['kind'],string>={image:'Picture',text:'Text',shape:'Shape',line:'Line',frame:'Frame',icon:'Icon',group:'Group'};
const KIND_ICON:Record<Layer['kind'],React.ReactNode>={image:<ImageIcon aria-hidden="true"/>,text:<Type aria-hidden="true"/>,shape:<Square aria-hidden="true"/>,line:<Minus aria-hidden="true"/>,frame:<SquareDashed aria-hidden="true"/>,icon:<Shapes aria-hidden="true"/>,group:<Group aria-hidden="true"/>};
const STYLE_NAMES=new Set(Object.values(TEXT_STYLES).map(t=>t.label));
/** A layer's name as the panel and the Layers list show it: a text shows its words until it is renamed. */
export function layerTitle(l:Layer){return l.kind==='text'&&STYLE_NAMES.has(l.name)?l.text:l.name}
const round=(n:number,d=0)=>Math.round(n*10**d)/10**d;

/** The brand kit's colours, then white and black, as swatches. */
function useSwatches(){
 const {kit}=useBrandKit();
 return React.useMemo(()=>{
  const list:Swatch[]=(kit?.colours??[]).flatMap(c=>{const hex=cleanHex(c?.hex);return hex?[{hex,name:c.name?.trim()||hex}]:[]});
  for(const [hex,name] of [['#FFFFFF','White'],['#000000','Black']] as const)if(!list.some(s=>s.hex.toUpperCase()===hex))list.push({hex,name});
  return list;
 },[kit]);
}

// ── The header: what is selected, and what can be done to it ──
export function SelectionHeader({doc,page,ids,readOnly,mod,actions}:{doc:EditorDoc;page:string;ids:string[];readOnly:boolean;mod:string;actions:PanelActions}){
 const layers=ids.map(id=>doc.layers[id]).filter((l):l is Layer=>!!l);
 if(!layers.length)return <PanelHeader icon={<File aria-hidden="true"/>} kind="Page" title={doc.pages.length>1?`Page ${pageIndex(doc,page)+1} of ${doc.pages.length}`:'Page'}/>;
 const one=layers.length===1?layers[0]:null;
 const locked=layers.every(l=>l.locked),hidden=layers.every(l=>l.hidden);
 const groups=layers.some(l=>l.kind==='group');
 // Lock and Hide are in More, so the name has the room; the type's icon says when the selection is locked or hidden.
 const state=[locked&&'locked',hidden&&'hidden'].filter(Boolean).join(' and ')||undefined;
 return <PanelHeader icon={locked?<Lock aria-hidden="true"/>:hidden?<EyeOff aria-hidden="true"/>:one?KIND_ICON[one.kind]:<Layers aria-hidden="true"/>}
  kind={one?LAYER_KIND[one.kind]:'Selection'} state={state} title={one?layerTitle(one):`${layers.length} layers`}
  onRename={one?name=>actions.rename(one.id,name):undefined} nameLabel={one?`${LAYER_KIND[one.kind]} name`:undefined} disabled={readOnly}>
  <PanelIconButton label="Duplicate" keys={`${mod}D`} disabled={readOnly} onClick={actions.duplicate}><Copy aria-hidden="true"/></PanelIconButton>
  <PanelIconButton label="Delete" keys="Delete" className="danger" disabled={readOnly} onClick={actions.remove}><Trash2 aria-hidden="true"/></PanelIconButton>
  <Menu label="More" size="sm" trigger={<MoreHorizontal aria-hidden="true"/>}>
   <MenuItem icon={locked?<LockOpen/>:<Lock/>} disabled={readOnly} onSelect={()=>actions.flag('locked',!locked)}>{locked?'Unlock':'Lock'}</MenuItem>
   <MenuItem icon={hidden?<Eye/>:<EyeOff/>} disabled={readOnly} onSelect={()=>actions.flag('hidden',!hidden)}>{hidden?'Show':'Hide'}</MenuItem>
   <MenuSeparator/>
   <MenuItem icon={<ArrowUp/>} disabled={readOnly} detail={`${mod}]`} onSelect={()=>actions.order('forward')}>Bring forward</MenuItem>
   <MenuItem icon={<ArrowDown/>} disabled={readOnly} detail={`${mod}[`} onSelect={()=>actions.order('backward')}>Send backward</MenuItem>
   <MenuItem icon={<BringToFront/>} disabled={readOnly} detail={`${mod}Shift+]`} onSelect={()=>actions.order('front')}>Bring to front</MenuItem>
   <MenuItem icon={<SendToBack/>} disabled={readOnly} detail={`${mod}Shift+[`} onSelect={()=>actions.order('back')}>Send to back</MenuItem>
   {(layers.length>1||groups)&&<MenuSeparator/>}
   {layers.length>1&&<MenuItem icon={<Group/>} disabled={readOnly} detail={`${mod}G`} onSelect={actions.group}>Group</MenuItem>}
   {groups&&<MenuItem icon={<Ungroup/>} disabled={readOnly} detail={`${mod}Shift+G`} onSelect={actions.ungroup}>Ungroup</MenuItem>}
   <MenuSeparator/>
   <MenuItem icon={<Layers/>} onSelect={actions.showLayers}>Show in Layers</MenuItem>
  </Menu>
 </PanelHeader>;
}

export function DesignPanel({doc,page,ids,readOnly,mod,actions,baseTitle}:{doc:EditorDoc;page:string;ids:string[];readOnly:boolean;mod:string;actions:PanelActions;baseTitle:string}){
 const layers=ids.map(id=>doc.layers[id]).filter((l):l is Layer=>!!l);
 // Leaving a field closes its undo step: typing in one field, then another, is two steps; letting go of a
 // slider closes its drag, so two drags of the same slider are two steps.
 // Pressing a slider moves its value before the focus reaches it: the blur of whatever had the focus then must not close
 // the step that press just opened (its own gesture already started a new step), or one drag would be two steps.
 return <div className="canvas-design" onBlur={e=>{if(!(e.relatedTarget as HTMLElement|null)?.matches?.('input[type="range"]'))actions.endGesture()}} onPointerUp={e=>{if((e.target as HTMLElement).matches?.('input[type="range"]'))actions.endGesture()}}>
  {layers.length===0?<PagePanel doc={doc} page={page} readOnly={readOnly} actions={actions} baseTitle={baseTitle}/>
   :layers.length===1&&layers[0].kind!=='group'?<OnePanel layer={layers[0] as DrawnLayer} doc={doc} readOnly={readOnly} actions={actions}/>
   :<ManyPanel doc={doc} layers={layers} readOnly={readOnly} mod={mod} actions={actions}/>}
 </div>;
}

// ── Nothing selected: the page, then a way to its layers ──
function PagePanel({doc,page,readOnly,actions,baseTitle}:{doc:EditorDoc;page:string;readOnly:boolean;actions:PanelActions;baseTitle:string}){
 const swatches=useSwatches();
 const bg=pageOf(doc,page)?.background,colour=bg?.kind==='colour'?bg.colour:BLANK_PAGE;
 const set=(next:Parameters<typeof edit.setBackground>[2],gesture?:string)=>actions.change(d=>edit.setBackground(d,page,next),gesture);
 const n=drawOrder(doc,page).length;
 return <>
  <InspectorSection section="page" title="Page">
   <div className="ds-inspector-row"><span className="ds-inspector-label">Size</span><p className="ds-help">{doc.width} × {doc.height} px. Every page is this size.</p></div>
   <ChoiceRow label="Background" value={bg?.kind==='colour'?'colour':'picture'} disabled={readOnly}
    choices={[{value:'picture',label:'Your picture',title:baseTitle},{value:'colour',label:'A colour'}]}
    onChange={v=>set(v==='picture'?{kind:'picture',asset:pictureKey(doc.base)}:{kind:'colour',colour})}/>
   {bg?.kind==='colour'&&<ColourField label="Background colour" value={{colour:bg.colour,gradient:bg.gradient}} gradients brand={swatches} doc={doc} disabled={readOnly} gesture={'background:'+page}
    onEnd={actions.endGesture} pickFromCanvas={actions.pickFromCanvas}
    onChange={(p,g)=>set(p.gradient?{kind:'colour',colour:p.colour,gradient:p.gradient}:{kind:'colour',colour:p.colour==='transparent'?BLANK_PAGE:p.colour},g)}/>}
  </InspectorSection>
  <InspectorSection section="layers" title="Layers" fold="open">
   <p className="ds-help">{n===0?'Nothing on this page yet. Add text, photos or icons from the left.':`${n} ${n===1?'layer':'layers'} on this page. Click one on the canvas to change it here.`}</p>
   <ActionRow><Button size="sm" icon={<Layers aria-hidden="true"/>} onClick={actions.showLayers}>Show layers</Button></ActionRow>
  </InspectorSection>
 </>;
}

// ── One layer: its own section first ──
function OnePanel({layer,doc,readOnly,actions}:{layer:DrawnLayer;doc:EditorDoc;readOnly:boolean;actions:PanelActions}){
 const swatches=useSwatches(),{kit}=useBrandKit();
 const locked=lockedIn(doc,layer.id),off=readOnly||locked;
 const patch=(p:Partial<DrawnLayer>,field?:string)=>actions.change(d=>edit.update(d,layer.id,p),field?`${field}:${layer.id}`:undefined);
 /** A colour setting through the one picker: each of its gestures is one undo step. */
 const colourProps=(field:string)=>({brand:swatches,doc,disabled:off,gesture:`${field}:${layer.id}`,onEnd:actions.endGesture,pickFromCanvas:actions.pickFromCanvas});
 const position=<PositionSection key={'position:'+layer.id} layer={layer} doc={doc} off={off} actions={actions} patch={patch}/>;
 const opacity=<InspectorSection section="opacity" title="Opacity" fold="open">
  <SliderField label="Opacity" unit="%" min={0} max={100} value={round(opacityOf(layer)*100)} disabled={off} onChange={n=>patch({opacity:n/100},'opacity')}/>
 </InspectorSection>;
 if(layer.kind==='text')return <>
  <TextSection layer={layer} doc={doc} swatches={swatches} kit={kit} off={off} actions={actions}/>
  <ParagraphSection layer={layer} off={off} actions={actions} patch={patch}/>
  <EffectsSection layer={layer} doc={doc} off={off} brand={swatches} onEnd={actions.endGesture} pickFromCanvas={actions.pickFromCanvas}
   onSet={(e,g)=>actions.change(d=>{edit.setEffect(d,layer.id,e);fitHeight(d,layer.id,actions)},g)}/>
  {position}{opacity}
 </>;
 if(layer.kind==='image')return <>
  <InspectorSection section="photo" title="Photo">
   <ToggleRow label="Flip left to right" checked={!!layer.flipX} disabled={off} onChange={flipX=>patch({flipX})}/>
   <ToggleRow label="Flip upside down" checked={!!layer.flipY} disabled={off} onChange={flipY=>patch({flipY})}/>
  </InspectorSection>
  <InspectorSection section="corners" title="Corners" fold="open">
   <SliderField label="Corner radius" unit="px" min={0} max={Math.round(Math.min(layer.width,layer.height)/2)} value={round(layer.radius??0)} disabled={off} onChange={radius=>patch({radius},'radius')}/>
  </InspectorSection>
  {position}{opacity}
  {layer.credit&&<CreditSection credit={layer.credit}/>}
 </>;
 return <>
  {layer.kind==='shape'&&<>
   <InspectorSection section="colours" title="Colour">
    <ColourField label="Fill" value={{colour:layer.fill,gradient:layer.gradient}} gradients {...colourProps('fill')}
     onChange={(p,g)=>actions.change(d=>edit.setFill(d,layer.id,{fill:p.colour==='transparent'?layer.fill:p.colour,gradient:p.gradient??null}),g)}/>
   </InspectorSection>
   <InspectorSection section="stroke" title="Outline" fold="open">
    <ColourField label="Outline colour" value={{colour:layer.stroke}} none {...colourProps('stroke')}
     onChange={(p,g)=>actions.change(d=>edit.update(d,layer.id,p.colour!=='transparent'&&!layer.strokeWidth?{stroke:p.colour,strokeWidth:Math.max(2,Math.round(Math.min(doc.width,doc.height)*0.004))}:{stroke:p.colour}),g)}/>
    {layer.stroke!=='transparent'&&<SliderField label="Outline width" unit="px" min={0} max={Math.max(40,Math.round(Math.min(layer.width,layer.height)/4))} value={round(layer.strokeWidth)} disabled={off} onChange={strokeWidth=>patch({strokeWidth},'strokeWidth')}/>}
   </InspectorSection>
  </>}
  {layer.kind==='icon'&&<>
   <InspectorSection section="colours" title="Colour">
    <ColourField label="Colour" value={{colour:layer.color}} {...colourProps('color')} onChange={(p,g)=>actions.change(d=>edit.update(d,layer.id,{color:p.colour}),g)}/>
   </InspectorSection>
   {/* A solid icon has no lines to weigh. */}
   {!layer.fill&&<InspectorSection section="stroke" title="Line" fold="open">
    <SliderField label="Line weight" min={0.5} max={4} step={0.25} value={layer.strokeWidth} disabled={off} onChange={strokeWidth=>patch({strokeWidth},'strokeWidth')}/>
   </InspectorSection>}
  </>}
  {(layer.kind==='line'||layer.kind==='frame')&&<>
   <InspectorSection section="colours" title="Colour">
    <ColourField label="Colour" value={{colour:layer.stroke}} {...colourProps('stroke')} onChange={(p,g)=>actions.change(d=>edit.update(d,layer.id,{stroke:p.colour}),g)}/>
   </InspectorSection>
   <InspectorSection section="stroke" title="Line" fold="open">
    <SliderField label="Line weight" unit="px" min={1} max={Math.max(40,Math.round(Math.min(doc.width,doc.height)*0.05))} value={round(layer.strokeWidth)} disabled={off} onChange={strokeWidth=>patch({strokeWidth},'strokeWidth')}/>
    {layer.kind==='line'&&<>
     <ToggleRow label="Dashed" checked={layer.dash} disabled={off} onChange={dash=>patch({dash})}/>
     <ChoiceRow label="Arrowheads" value={layer.arrow} disabled={off} choices={[{value:'none',label:'None'},{value:'end',label:'One end'},{value:'both',label:'Both ends'}]} onChange={arrow=>patch({arrow})}/>
    </>}
   </InspectorSection>
   {layer.kind==='frame'&&<InspectorSection section="corners" title="Corners" fold="open">
    <SliderField label="Corner radius" unit="px" min={0} max={Math.round(Math.min(layer.width,layer.height)/2)} value={round(layer.radius)} disabled={off} onChange={radius=>patch({radius},'radius')}/>
   </InspectorSection>}
  </>}
  {position}{opacity}
 </>;
}

/** Size, place and turn, folded until the person opens it (rule 14). W and H keep the proportions while the
 *  link beside them is on (on at first for pictures and icons). */
function PositionSection({layer,doc,off,actions,patch}:{layer:DrawnLayer;doc:EditorDoc;off:boolean;actions:PanelActions;patch:(p:Partial<DrawnLayer>,field?:string)=>boolean}){
 const [keep,setKeep]=React.useState(layer.kind==='image'||layer.kind==='icon');
 const isText=layer.kind==='text';
 return <InspectorSection section="position" title="Position and size" fold="closed">
  <NumberPair disabled={off} link={isText?undefined:{on:keep,onToggle:()=>setKeep(k=>!k)}}
   first={{label:'W',unit:'px',min:1,max:doc.width*4,value:layer.width,onChange:w=>patch(keep&&!isText&&layer.width>0?{width:w,height:round(w*layer.height/layer.width,2)}:{width:w},'w'),title:keep&&!isText?'Height follows, to keep its shape':undefined}}
   second={{label:'H',unit:'px',min:1,max:doc.height*4,value:layer.height,onChange:h=>patch(keep&&!isText&&layer.height>0?{height:h,width:round(h*layer.width/layer.height,2)}:{height:h},'h'),title:isText?'Set by the text and its size':undefined}}/>
  <NumberPair disabled={off}
   first={{label:'X',unit:'px',min:-doc.width*4,max:doc.width*4,value:layer.x,onChange:x=>patch({x},'x')}}
   second={{label:'Y',unit:'px',min:-doc.height*4,max:doc.height*4,value:layer.y,onChange:y=>patch({y},'y')}}/>
  <div className="ds-inspector-pair"><NumberField label="Rotation" unit="°" min={-360} max={360} value={layer.rotation} disabled={off} onChange={rotation=>patch({rotation},'rotation')}/></div>
  <AlignButtons label="Align to the page" disabled={off} onAlign={actions.align}/>
 </InspectorSection>;
}

/** Who took a photo placed from a photo library, after the settings (it is not one): "Photo by <name> on
 *  <library>", the name linked to their page and the library to the photo's own page. */
function CreditSection({credit}:{credit:PhotoCredit}){
 const library=credit.provider.charAt(0).toUpperCase()+credit.provider.slice(1);
 return <InspectorSection section="credit" title="Credit">
  <p className="ds-help">Photo by <a className="ds-link" href={credit.href} target="_blank" rel="noopener noreferrer">{credit.name}</a> on <a className="ds-link" href={credit.page} target="_blank" rel="noopener noreferrer">{library}</a></p>
 </InspectorSection>;
}

/** A text's box height after a change: its lines, or the arc of curved text (measured as the canvas draws it). */
function fitHeight(d:import('immer').Draft<EditorDoc>,id:string,actions:PanelActions){
 const l=d.layers[id];if(!l||l.kind!=='text')return;
 const h=fitTextHeight(l as TextLayer,actions.family(l as TextLayer));
 if(Math.abs(h-l.height)>0.01)l.height=h;
}
/** A change to a text and its box height together (one undo step, or part of `field`'s gesture). */
const fitter=(layer:TextLayer,actions:PanelActions)=>(p:Partial<TextLayer>,field?:string)=>actions.change(d=>{edit.update(d,layer.id,p);fitHeight(d,layer.id,actions)},field?`${field}:${layer.id}`:undefined);

/** The text itself: font, weight, size, colour, then its words. */
function TextSection({layer,doc,swatches,kit,off,actions}:{layer:TextLayer;doc:EditorDoc;swatches:Swatch[];kit:ReturnType<typeof useBrandKit>['kit'];off:boolean;actions:PanelActions}){
 const family=fontByName(layer.font),weights=weightsOf(layer.font),fit=fitter(layer,actions);
 const missing=actions.fontMissing(layer.font);
 // The contrast hint: the text's colour over what is behind it, below 4.5:1.
 const ratio=worstContrast(layer.color,actions.behind(layer));
 const low=ratio!==null&&ratio<LOW_CONTRAST;
 const weightControl=!family?.variable&&weights.length<=1?null
  :family?.variable?<SliderField label="Weight" min={family.variable.min} max={family.variable.max} step={1} value={nearestWeight(layer.font,layer.fontWeight)} disabled={off} onChange={fontWeight=>fit({fontWeight},'fontWeight')}/>
  :weights.length<=3?<ChoiceRow label="Weight" value={String(nearestWeight(layer.font,layer.fontWeight))} disabled={off} choices={weights.map(w=>({value:String(w),label:weightName(w)}))} onChange={w=>fit({fontWeight:Number(w)})}/>
  :<InspectorRow label="Weight"><Select value={String(nearestWeight(layer.font,layer.fontWeight))} disabled={off} onChange={e=>fit({fontWeight:Number(e.target.value)})}>{weights.map(w=><option key={w} value={w}>{weightName(w)} ({w})</option>)}</Select></InspectorRow>;
 return <InspectorSection section="text" title="Text">
  <FontField value={layer.font} missing={missing} disabled={off} kit={kit} doc={doc}
   onPick={font=>fit({font,fontWeight:nearestWeight(font,layer.fontWeight),italic:layer.italic&&fontByName(font)?.italic?true:false})}/>
  {weightControl}
  {family?.italic&&<ToggleRow label="Italic" checked={!!layer.italic} disabled={off} onChange={italic=>fit({italic})}/>}
  <NumberField label="Size" unit="px" min={4} max={4000} value={layer.fontSize} disabled={off} onChange={fontSize=>fit({fontSize},'fontSize')}/>
  <ColourField label="Colour" value={{colour:layer.color}} brand={swatches} doc={doc} disabled={off} gesture={`color:${layer.id}`} onEnd={actions.endGesture} pickFromCanvas={actions.pickFromCanvas}
   onChange={(p,g)=>actions.change(d=>edit.update(d,layer.id,{color:p.colour}),g)}
   hint={low?<p className="ds-help canvas-contrast" role="status" data-low-contrast><span className="ds-badge warn">Low contrast</span> {round(ratio!,1)}:1 against what’s behind it. Text reads best at 4.5:1 or more.</p>:null}/>
  <InspectorRow label="Words" hint={`${layer.text.length} / ${TEXT_MAX}. Or double-click the text on the canvas.`}>
   <Textarea rows={3} maxLength={TEXT_MAX} value={layer.text} disabled={off} dir="auto" onChange={e=>fit({text:e.target.value},'text')}/>
  </InspectorRow>
  <ActionRow><Button size="sm" icon={<Type aria-hidden="true"/>} disabled={off} onClick={()=>actions.typeOnCanvas(layer.id)} title="Or press Enter with the text selected">Type on the canvas</Button></ActionRow>
 </InspectorSection>;
}

/** How the lines sit: alignment, line spacing, letter spacing. */
function ParagraphSection({layer,off,actions,patch}:{layer:TextLayer;off:boolean;actions:PanelActions;patch:(p:Partial<DrawnLayer>,field?:string)=>boolean}){
 const fit=fitter(layer,actions);
 return <InspectorSection section="paragraph" title="Paragraph" fold="open">
  <ChoiceRow label="Alignment" value={layer.align} disabled={off} choices={[{value:'left',label:'Left'},{value:'center',label:'Centre'},{value:'right',label:'Right'}]} onChange={align=>patch({align})}/>
  <SliderField label="Line spacing" unit="×" min={0.8} max={2.5} step={0.05} value={round(lineHeightOf(layer),2)} disabled={off} onChange={lineHeight=>fit({lineHeight},'lineHeight')}/>
  <SliderField label="Letter spacing" unit="px" min={-Math.round(layer.fontSize*0.1)} max={Math.round(layer.fontSize*0.5)} value={round(layer.letterSpacing??0)} disabled={off} onChange={letterSpacing=>fit({letterSpacing},'letterSpacing')}/>
 </InspectorSection>;
}

const ALIGN_BUTTONS:{how:Align;label:string;icon:React.ReactNode}[]=[
 {how:'left',label:'Left',icon:<AlignStartVertical aria-hidden="true"/>},{how:'centre',label:'Centre',icon:<AlignCenterVertical aria-hidden="true"/>},{how:'right',label:'Right',icon:<AlignEndVertical aria-hidden="true"/>},
 {how:'top',label:'Top',icon:<AlignStartHorizontal aria-hidden="true"/>},{how:'middle',label:'Middle',icon:<AlignCenterHorizontal aria-hidden="true"/>},{how:'bottom',label:'Bottom',icon:<AlignEndHorizontal aria-hidden="true"/>},
];
function AlignButtons({label,disabled,onAlign}:{label:string;disabled:boolean;onAlign:(how:Align)=>void}){
 const id=React.useId();
 return <div className="ds-inspector-row" data-editor-row>
  <span className="ds-inspector-label" data-editor-label id={id}>{label}</span>
  <div className="canvas-align-grid" role="group" aria-labelledby={id}>
   {ALIGN_BUTTONS.map(b=><Button key={b.how} size="sm" icon={b.icon} disabled={disabled} onClick={()=>onAlign(b.how)}>{b.label}</Button>)}
  </div>
 </div>;
}

// ── Several layers, or a group: align and group first, then what they share ──
function ManyPanel({doc,layers,readOnly,mod,actions}:{doc:EditorDoc;layers:Layer[];readOnly:boolean;mod:string;actions:PanelActions}){
 const ids=layers.map(l=>l.id),b=boundsOf(doc,ids),off=readOnly;
 const movable=ids.filter(id=>!lockedIn(doc,id));
 const drawn=ids.flatMap(id=>descendants(doc,id));
 const key=ids.join(',');
 const moveTo=(x:number|null,y:number|null)=>{if(!b)return;const dx=x===null?0:x-b.x,dy=y===null?0:y-b.y;actions.change(d=>{for(const id of movable)edit.nudge(d,id,dx,dy)},(x===null?'y:':'x:')+key)};
 const shared=drawn.length?opacityOf(drawn[0]):1,same=drawn.every(l=>opacityOf(l)===shared);
 const oneGroup=layers.length===1&&layers[0].kind==='group';
 const groups=layers.some(l=>l.kind==='group');
 return <>
  <InspectorSection section="align" title={oneGroup?'Align':'Align and distribute'}>
   <AlignButtons label={oneGroup?'To the page':'To each other'} disabled={off||!movable.length} onAlign={actions.align}/>
   {!oneGroup&&<div className="ds-inspector-row" data-editor-row>
    <span className="ds-inspector-label" data-editor-label id="canvas-distribute">Distribute</span>
    <ActionRow label="Distribute">
     <Button size="sm" icon={<AlignHorizontalSpaceAround aria-hidden="true"/>} disabled={off||movable.length<3} onClick={()=>actions.distribute('x')} title="Even gaps from left to right (three or more layers)">Across</Button>
     <Button size="sm" icon={<AlignVerticalSpaceAround aria-hidden="true"/>} disabled={off||movable.length<3} onClick={()=>actions.distribute('y')} title="Even gaps from top to bottom (three or more layers)">Down</Button>
    </ActionRow>
   </div>}
  </InspectorSection>
  <InspectorSection section="group" title="Group" fold="open">
   <p className="ds-help">{oneGroup?`A group of ${drawn.length} layers: they move and resize together.`:`${layers.length} layers selected. Group them to move them as one.`}</p>
   <ActionRow>
    {layers.length>1&&<Button size="sm" icon={<Group aria-hidden="true"/>} disabled={readOnly} onClick={actions.group} title={`${mod}G`}>Group</Button>}
    {groups&&<Button size="sm" icon={<Ungroup aria-hidden="true"/>} disabled={readOnly} onClick={actions.ungroup} title={`${mod}Shift+G`}>Ungroup</Button>}
   </ActionRow>
  </InspectorSection>
  <InspectorSection section="position" title="Position and size" fold="closed">
   <p className="ds-help">Resize them together with the handles on the canvas.</p>
   {b&&<NumberPair disabled
    first={{label:'W',unit:'px',min:0,max:doc.width*8,value:round(b.width),onChange:()=>{},title:'Resize with the handles on the canvas'}}
    second={{label:'H',unit:'px',min:0,max:doc.height*8,value:round(b.height),onChange:()=>{},title:'Resize with the handles on the canvas'}}/>}
   {b&&<NumberPair disabled={off||!movable.length}
    first={{label:'X',unit:'px',min:-doc.width*4,max:doc.width*4,value:round(b.x),onChange:x=>moveTo(x,null)}}
    second={{label:'Y',unit:'px',min:-doc.height*4,max:doc.height*4,value:round(b.y),onChange:y=>moveTo(null,y)}}/>}
  </InspectorSection>
  {drawn.length>0&&<InspectorSection section="opacity" title="Opacity" fold="open">
   <SliderField label="Opacity" unit="%" min={0} max={100} value={round(shared*100)} disabled={off}
    onChange={n=>actions.change(d=>{for(const l of drawn)if(!lockedIn(doc,l.id))edit.update(d,l.id,{opacity:n/100})},'opacity:'+key)}/>
   {!same&&<p className="ds-help" data-mixed>Mixed: they differ. Moving it gives them all the same opacity.</p>}
  </InspectorSection>}
 </>;
}

