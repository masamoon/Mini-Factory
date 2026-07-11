import { Application, Graphics, Text } from 'pixi.js'
import { TUNING } from '../config'
import { add, DIRECTION_VECTOR } from '../sim/geometry'
import { partFootprint } from '../sim/parts'
import type { ConnectionState, EditorTool, EnvironmentState, PartState, Point, ResourceState, SimState } from '../sim'
import { extendGridPath, isStationaryLongPress, pathDirection } from './gesturePath'

export interface BoardGesture { tiles:Point[];startPart?:PartState;endPart?:PartState;startConnection?:ConnectionState;longPress:boolean }
const COLORS={board:0xc7b991,grid:0xa69976,rock:0x555650,brass:0xb37a3d,steel:0x69777b,dark:0x25231f,paper:0xf5edd8,fire:0xf29a43,green:0x3f7567,accent:0xdd704e,blue:0x92c2ba,blank:0xd3a968}

export class BoardRenderer{
  readonly app=new Application()
  private background=new Graphics();private graphics=new Graphics();private tileSize=32;private offsetX=0;private offsetY=0;private state?:SimState;private selectedTool:EditorTool='select';private selectedPartId?:string;private selectedConnectionId?:string
  private labels=new Map<string,Text>();private visibleLabels=new Set<string>()
  private gestureTiles:Point[]=[];private pointerDownAt=0;private pointerId?:number;private pointerStart?:Point;private pointerStartCanvas?:Point;private pointerTravelled=false
  private resizeObserver?:ResizeObserver;private renderFrame?:number;private renderCount=0;private destroyed=false
  constructor(private readonly host:HTMLElement,private readonly onGesture:(gesture:BoardGesture)=>void){}

  async init():Promise<void>{
    await this.app.init({resizeTo:this.host,antialias:true,backgroundAlpha:0,resolution:Math.min(2,devicePixelRatio)})
    this.host.appendChild(this.app.canvas);this.app.canvas.style.touchAction='none';this.app.canvas.style.userSelect='none';this.app.stage.addChild(this.background,this.graphics);this.app.ticker.stop()
    this.app.canvas.addEventListener('pointerdown',this.pointerDown);this.app.canvas.addEventListener('pointermove',this.pointerMove);this.app.canvas.addEventListener('pointerup',this.pointerUp);this.app.canvas.addEventListener('pointercancel',this.pointerCancel);this.app.canvas.addEventListener('contextmenu',(event)=>event.preventDefault())
    this.resizeObserver=new ResizeObserver(()=>{if(this.destroyed)return;this.app.resize();this.requestRender()});this.resizeObserver.observe(this.host)
  }
  setTool(tool:EditorTool):void{this.selectedTool=tool;this.app.canvas.dataset.selectedTool=tool;this.requestRender()}
  setSelectedPart(id?:string):void{this.selectedPartId=id;this.app.canvas.dataset.selectedPart=id??'';this.requestRender()}
  setSelectedConnection(id?:string):void{this.selectedConnectionId=id;this.app.canvas.dataset.selectedConnection=id??'';this.requestRender()}
  destroy():void{this.destroyed=true;this.resizeObserver?.disconnect();if(this.renderFrame!==undefined)cancelAnimationFrame(this.renderFrame);this.labels.clear();this.app.destroy(true)}

  private eventCanvasPoint=(event:PointerEvent):Point=>{const rect=this.app.canvas.getBoundingClientRect();return{x:(event.clientX-rect.left)*(this.app.screen.width/rect.width),y:(event.clientY-rect.top)*(this.app.screen.height/rect.height)}}
  private eventTile=(event:PointerEvent):Point|undefined=>{if(!this.state)return;const point=this.eventCanvasPoint(event),x=(point.x-this.offsetX)/this.tileSize,y=(point.y-this.offsetY)/this.tileSize;if(x<-.35||y<-.35||x>=this.state.width+.35||y>=this.state.height+.35)return;return{x:Math.max(0,Math.min(this.state.width-1,Math.floor(x))),y:Math.max(0,Math.min(this.state.height-1,Math.floor(y)))}}
  private pointerDown=(event:PointerEvent):void=>{const tile=this.eventTile(event);if(!tile)return;event.preventDefault();this.pointerId=event.pointerId;this.pointerDownAt=performance.now();this.gestureTiles=[tile];this.pointerStart={x:event.clientX,y:event.clientY};this.pointerStartCanvas=this.eventCanvasPoint(event);this.pointerTravelled=false;this.app.canvas.setPointerCapture(event.pointerId);this.requestRender()}
  private pointerMove=(event:PointerEvent):void=>{if(event.pointerId!==this.pointerId)return;event.preventDefault();for(const sample of event.getCoalescedEvents?.()??[event])this.appendSample(sample);this.requestRender()}
  private pointerUp=(event:PointerEvent):void=>{if(event.pointerId!==this.pointerId||!this.state||!this.gestureTiles.length)return;event.preventDefault();this.appendSample(event);const tiles=this.gestureTiles.map((point)=>({...point})),first=tiles[0]!,last=tiles.at(-1)!,startConnection=this.pointerStartCanvas?this.connectionAt(this.pointerStartCanvas):undefined;const gesture={tiles,startPart:this.partAt(first),endPart:this.partAt(last),startConnection,longPress:isStationaryLongPress(performance.now()-this.pointerDownAt,this.pointerTravelled,tiles.length)};this.resetPointer();this.requestRender();this.onGesture(gesture)}
  private pointerCancel=(event:PointerEvent):void=>{if(event.pointerId===this.pointerId){this.resetPointer();this.requestRender()}}
  private appendSample(event:PointerEvent):void{if(this.pointerStart&&Math.hypot(event.clientX-this.pointerStart.x,event.clientY-this.pointerStart.y)>=8)this.pointerTravelled=true;const tile=this.eventTile(event);if(tile)this.gestureTiles=extendGridPath(this.gestureTiles,tile)}
  private resetPointer():void{this.pointerId=undefined;this.pointerStart=undefined;this.pointerStartCanvas=undefined;this.pointerTravelled=false;this.gestureTiles=[]}
  private requestRender():void{if(this.destroyed||!this.state||this.renderFrame!==undefined)return;this.renderFrame=requestAnimationFrame(()=>{this.renderFrame=undefined;if(this.state)this.render(this.state)})}
  private partAt(point:Point):PartState|undefined{return this.state?.parts.slice().reverse().find((part)=>partFootprint(part).some((cell)=>cell.x===point.x&&cell.y===point.y))}
  private center(point:Point):Point{return{x:this.offsetX+(point.x+.5)*this.tileSize,y:this.offsetY+(point.y+.5)*this.tileSize}}
  private partCenter(part:PartState):Point{return part.type==='largeGear'?this.center({x:part.pos.x+.5,y:part.pos.y+.5}):part.type==='conveyor'&&part.path[0]?this.center(part.path[0]):this.center(part.pos)}

  render(state:SimState,previous:SimState=state,interpolation=1):void{
    if(this.destroyed)return;this.state=state;this.renderCount++;const alpha=Math.max(0,Math.min(1,interpolation)),bg=this.background,g=this.graphics;bg.clear();g.clear();this.visibleLabels.clear()
    this.app.canvas.dataset.renderCount=String(this.renderCount);this.app.canvas.dataset.rendererMode='interpolated';this.app.canvas.dataset.selectedTool=this.selectedTool;this.app.canvas.dataset.selectedPart=this.selectedPartId??'';this.app.canvas.dataset.selectedConnection=this.selectedConnectionId??'';this.app.canvas.dataset.selectedFacing=state.parts.find((part)=>part.id===this.selectedPartId)?.facing??'';this.app.canvas.dataset.partCount=String(state.parts.filter((part)=>!part.fixed).length);this.app.canvas.dataset.connectionCount=String(state.connections.length);this.app.canvas.dataset.jammed=String(state.parts.filter((part)=>part.jamReason).length);this.app.canvas.dataset.weightLift=String(Math.max(0,...state.environment.filter((entry)=>entry.type==='weight').map((entry)=>entry.value)));this.app.canvas.dataset.tick=String(state.tick);this.app.canvas.dataset.previewFootprint=this.gestureTiles.length&&this.selectedTool==='largeGear'?'4':'0'
    this.app.canvas.setAttribute('aria-label',`Machine workbench, ${state.parts.filter((part)=>!part.fixed).length} parts, ${state.parts.filter((part)=>part.jamReason).length} jammed`)
    this.tileSize=Math.max(18,Math.floor(Math.min(this.app.screen.width/state.width,this.app.screen.height/state.height)*.94));this.offsetX=Math.floor((this.app.screen.width-state.width*this.tileSize)/2);this.offsetY=Math.floor((this.app.screen.height-state.height*this.tileSize)/2)
    bg.roundRect(this.offsetX-5,this.offsetY-5,state.width*this.tileSize+10,state.height*this.tileSize+10,10).fill({color:COLORS.board})
    for(let y=0;y<state.height;y++)for(let x=0;x<state.width;x++)bg.rect(this.offsetX+x*this.tileSize,this.offsetY+y*this.tileSize,this.tileSize,this.tileSize).stroke({color:COLORS.grid,width:1,alpha:.42})
    for(const rock of state.terrain){const p=this.center(rock),s=this.tileSize;bg.roundRect(p.x-s*.42,p.y-s*.42,s*.84,s*.84,s*.1).fill({color:COLORS.rock})}
    for(const environment of state.environment)environment.type==='pressDie'?this.drawPressFrame(bg,environment):this.drawEnvironment(bg,environment,state)
    for(const part of state.parts.filter((entry)=>entry.type==='conveyor'))this.drawPart(g,part,previous.parts.find((entry)=>entry.id===part.id),alpha)
    for(const connection of state.connections)this.drawConnection(g,connection,state,previous,alpha)
    for(const part of state.parts.filter((entry)=>entry.type!=='conveyor'))this.drawPart(g,part,previous.parts.find((entry)=>entry.id===part.id),alpha)
    for(const weight of state.environment.filter((entry)=>entry.type==='weight'))this.drawWeight(g,weight,state,previous,alpha)
    for(const resource of state.resources)this.drawResource(g,resource,state,previous,alpha)
    for(const resource of previous.resources.filter((entry)=>entry.location.kind==='onConveyor'&&!state.resources.some((current)=>current.id===entry.id)))this.drawDepartingResource(g,resource,previous,state,alpha)
    for(const environment of state.environment.filter((entry)=>entry.type==='pressDie'))this.drawPressMotion(g,environment)
    this.drawAvailablePorts(g,state,previous,alpha)
    this.drawSelection(g,state);this.drawPreview(g);for(const [key,label] of this.labels)label.visible=this.visibleLabels.has(key);this.app.renderer.render(this.app.stage)
  }

  private drawPressFrame(g:Graphics,entry:EnvironmentState):void{
    const p=this.center(entry.pos),s=this.tileSize,left=p.x-s*.55,right=p.x+s*.55,top=p.y-s*.55,bottom=p.y+s*1.5
    g.moveTo(left,bottom).lineTo(left,top).lineTo(right,top).lineTo(right,bottom).stroke({color:COLORS.dark,width:s*.12,cap:'round',join:'round',alpha:.72})
    g.moveTo(left,bottom).lineTo(right,bottom).stroke({color:COLORS.dark,width:s*.16,cap:'round',alpha:.72})
    g.moveTo(p.x-s*.3,p.y+s*.2).lineTo(p.x+s*.3,p.y+s*.2).stroke({color:COLORS.dark,width:s*.13,cap:'round'})
    g.moveTo(p.x-s*.23,p.y+s*.03).lineTo(p.x+s*.23,p.y+s*.03).stroke({color:COLORS.accent,width:s*.08,cap:'round'})
    g.roundRect(p.x-s*.27,p.y+s*.68,s*.54,s*.54,s*.08).stroke({color:COLORS.steel,width:s*.045,alpha:.7})
    this.label(`env-${entry.id}`,'RAM',{x:p.x,y:p.y+s*1.12},s*.12,COLORS.steel)
  }
  private drawPressMotion(g:Graphics,entry:EnvironmentState):void{const p=this.center(entry.pos),s=this.tileSize;this.arrow(g,{x:p.x,y:p.y+s*.88},{x:p.x,y:p.y+s*.35},COLORS.accent,Math.max(2,s*.055));g.roundRect(p.x-s*.28,p.y-s*.1,s*.56,s*.1,s*.02).fill({color:COLORS.blank}).stroke({color:COLORS.dark,width:Math.max(1,s*.025)})}

  private label(key:string,text:string,p:Point,size=this.tileSize*.16,color=COLORS.dark):void{
    let label=this.labels.get(key)
    if(!label){label=new Text({text,style:{fontFamily:'Inter, Avenir Next, sans-serif',fontSize:size,fontWeight:'800',fill:color,letterSpacing:1}});label.anchor.set(.5);this.labels.set(key,label);this.app.stage.addChild(label)}
    label.text=text;label.style.fontSize=Math.max(7,size);label.style.fill=color;label.position.set(p.x,p.y);label.visible=true;this.visibleLabels.add(key)
  }
  private arrow(g:Graphics,from:Point,to:Point,color=COLORS.green,width=Math.max(2,this.tileSize*.06)):void{
    const dx=to.x-from.x,dy=to.y-from.y,length=Math.max(1,Math.hypot(dx,dy)),ux=dx/length,uy=dy/length,head=Math.max(5,this.tileSize*.16),side=head*.55
    g.moveTo(from.x,from.y).lineTo(to.x,to.y).stroke({color,width,cap:'round'});g.poly([to.x,to.y,to.x-ux*head-uy*side,to.y-uy*head+ux*side,to.x-ux*head+uy*side,to.y-uy*head-ux*side]).fill({color})
  }
  private doubleArrow(g:Graphics,p:Point,v:Point,length:number,color:number):void{this.arrow(g,{x:p.x-v.x*length,y:p.y-v.y*length},{x:p.x+v.x*length,y:p.y+v.y*length},color);this.arrow(g,{x:p.x+v.x*length*.6,y:p.y+v.y*length*.6},{x:p.x-v.x*length,y:p.y-v.y*length},color)}

  private drawGear(g:Graphics,p:Point,r:number,angle:number,color:number):void{
    const teeth=r>this.tileSize*.55?16:10
    for(let i=0;i<teeth;i++){const a=angle+i*Math.PI*2/teeth,outer=r,inner=r*.78;g.poly([p.x+Math.cos(a-.11)*inner,p.y+Math.sin(a-.11)*inner,p.x+Math.cos(a-.055)*outer,p.y+Math.sin(a-.055)*outer,p.x+Math.cos(a+.055)*outer,p.y+Math.sin(a+.055)*outer,p.x+Math.cos(a+.11)*inner,p.y+Math.sin(a+.11)*inner]).fill({color})}
    g.circle(p.x,p.y,r*.78).fill({color});g.circle(p.x,p.y,r*.52).stroke({color:COLORS.dark,width:Math.max(2,this.tileSize*.05)});for(let i=0;i<4;i++){const a=angle+i*Math.PI/2;g.moveTo(p.x+Math.cos(a)*r*.18,p.y+Math.sin(a)*r*.18).lineTo(p.x+Math.cos(a)*r*.5,p.y+Math.sin(a)*r*.5).stroke({color:COLORS.dark,width:Math.max(2,this.tileSize*.045)})}g.circle(p.x,p.y,r*.14).fill({color:COLORS.dark})
  }
  private phase(part:PartState,previous:PartState|undefined,alpha:number):number{const before=previous?.phase??part.phase;let delta=part.phase-before;if(delta>TUNING.ANGLE_UNITS/2)delta-=TUNING.ANGLE_UNITS;if(delta<-TUNING.ANGLE_UNITS/2)delta+=TUNING.ANGLE_UNITS;return(before+delta*alpha)/TUNING.ANGLE_UNITS*Math.PI*2}
  private leverAxis(part:PartState,position:number):Point{const facing=DIRECTION_VECTOR[part.facing],tilt=(position/1000-.5)*.72,cos=Math.cos(tilt),sin=Math.sin(tilt);return{x:facing.x*cos-facing.y*sin,y:facing.x*sin+facing.y*cos}}
  private axlePort(part:PartState):Point{const p=this.partCenter(part);if(part.type!=='motor'&&part.type!=='burner')return p;const v=DIRECTION_VECTOR[part.facing];return{x:p.x+v.x*this.tileSize*.5,y:p.y+v.y*this.tileSize*.5}}
  private drawMotor(g:Graphics,part:PartState,color:number):void{
    const p=this.partCenter(part),s=this.tileSize,v=DIRECTION_VECTOR[part.facing],across={x:-v.y,y:v.x},horizontal=v.x!==0,bodyColor=part.jamReason?COLORS.accent:part.type==='burner'?COLORS.dark:COLORS.steel
    if(horizontal)g.roundRect(p.x-s*.36,p.y-s*.28,s*.68,s*.56,s*.12).fill({color:bodyColor}).stroke({color:COLORS.dark,width:s*.045})
    else g.roundRect(p.x-s*.28,p.y-s*.36,s*.56,s*.68,s*.12).fill({color:bodyColor}).stroke({color:COLORS.dark,width:s*.045})
    for(const offset of [-.17,0,.17]){const c={x:p.x+v.x*s*offset,y:p.y+v.y*s*offset};g.moveTo(c.x-across.x*s*.22,c.y-across.y*s*.22).lineTo(c.x+across.x*s*.22,c.y+across.y*s*.22).stroke({color:COLORS.dark,width:s*.035,alpha:.55})}
    const shoulder={x:p.x+v.x*s*.29,y:p.y+v.y*s*.29},port=this.axlePort(part);g.moveTo(shoulder.x,shoulder.y).lineTo(port.x,port.y).stroke({color:COLORS.dark,width:s*.16,cap:'round'});g.moveTo(shoulder.x,shoulder.y).lineTo(port.x,port.y).stroke({color,width:s*.085,cap:'round'});g.circle(port.x,port.y,s*.13).fill({color:COLORS.dark});g.circle(port.x,port.y,s*.07).fill({color:COLORS.paper})
    const back={x:p.x-v.x*s*.36,y:p.y-v.y*s*.36};g.moveTo(back.x-across.x*s*.2,back.y-across.y*s*.2).lineTo(back.x+across.x*s*.2,back.y+across.y*s*.2).stroke({color:COLORS.dark,width:s*.07,cap:'round'})
    if(part.torqueAvailable>0){const ratio=Math.min(1,part.torqueDemand/part.torqueAvailable),start={x:p.x+across.x*s*.36-v.x*s*.24,y:p.y+across.y*s*.36-v.y*s*.24},end={x:start.x+v.x*s*.48,y:start.y+v.y*s*.48},loadColor=ratio>=1?COLORS.accent:ratio>=.7?COLORS.brass:COLORS.green;g.moveTo(start.x,start.y).lineTo(end.x,end.y).stroke({color:COLORS.dark,width:s*.085,cap:'round'});g.moveTo(start.x,start.y).lineTo(start.x+(end.x-start.x)*ratio,start.y+(end.y-start.y)*ratio).stroke({color:loadColor,width:s*.05,cap:'round'})}
    if(part.type==='burner')g.circle(p.x,p.y,s*.12).fill({color:COLORS.fire,alpha:part.fuelTicks?1:.28})
    if(part.fixed)this.label(`part-${part.id}`,part.type==='motor'?'MOTOR':'ENGINE',{x:p.x-across.x*s*.36,y:p.y-across.y*s*.36},s*.12,COLORS.dark)
  }
  private drawPart(g:Graphics,part:PartState,previous:PartState|undefined,alpha:number):void{
    const p=this.partCenter(part),s=this.tileSize,angle=this.phase(part,previous,alpha),color=part.jamReason?COLORS.accent:part.powered?COLORS.brass:COLORS.steel
    if(part.type==='conveyor'){for(let i=0;i<part.path.length;i++){const cell=this.center(part.path[i]!),v=pathDirection(part.path,i);g.roundRect(cell.x-s*.46,cell.y-s*.3,s*.92,s*.6,s*.08).fill({color:part.jamReason?COLORS.accent:COLORS.dark});const shift=part.powered?((angle/(Math.PI*2))*s*.44)%(s*.22):0;for(let n=-1;n<2;n++)g.moveTo(cell.x-v.x*s*(n*.22-.1)+v.x*shift-v.y*s*.13,cell.y-v.y*s*(n*.22-.1)+v.y*shift+v.x*s*.13).lineTo(cell.x-v.x*s*(n*.22-.1)+v.x*shift+v.y*s*.13,cell.y-v.y*s*(n*.22-.1)+v.y*shift-v.x*s*.13).stroke({color:COLORS.paper,width:2,alpha:.45});const tip={x:cell.x+v.x*s*.2,y:cell.y+v.y*s*.2},tail={x:cell.x-v.x*s*.16,y:cell.y-v.y*s*.16};this.arrow(g,tail,tip,COLORS.paper,Math.max(1.5,s*.045))}return}
    if(part.type==='motor'||part.type==='burner')this.drawMotor(g,part,color)
    if(part.type==='smallGear')this.drawGear(g,p,s*.46,angle,color)
    if(part.type==='largeGear')this.drawGear(g,p,s*.9,angle,color)
    if(part.type==='crank'){g.circle(p.x,p.y,s*.38).fill({color});const pin={x:p.x+Math.cos(angle+part.phaseOffset/TUNING.ANGLE_UNITS*Math.PI*2)*s*TUNING.CRANK_THROW_TILES,y:p.y+Math.sin(angle+part.phaseOffset/TUNING.ANGLE_UNITS*Math.PI*2)*s*TUNING.CRANK_THROW_TILES};g.moveTo(p.x,p.y).lineTo(pin.x,pin.y).stroke({color:COLORS.dark,width:s*.09});g.circle(pin.x,pin.y,s*.075).fill({color:COLORS.paper});if(part.fixed)this.label(`part-${part.id}`,'CRANK',{x:p.x,y:p.y-s*.52},s*.15,COLORS.dark)}
    if(part.type==='cam'){const camAngle=angle+part.phaseOffset/TUNING.ANGLE_UNITS*Math.PI*2,points:number[]=[];for(let i=0;i<32;i++){const theta=i/32*Math.PI*2,difference=theta-camAngle,lobe=Math.max(0,Math.cos(difference)),radius=s*(.22+.16*lobe*lobe);points.push(p.x+Math.cos(theta)*radius,p.y+Math.sin(theta)*radius)}g.poly(points).fill({color}).stroke({color:COLORS.dark,width:Math.max(1.5,s*.045)});g.circle(p.x,p.y,s*.075).fill({color:COLORS.dark});const pin={x:p.x+Math.cos(camAngle)*s*.22,y:p.y+Math.sin(camAngle)*s*.22};g.circle(pin.x,pin.y,s*.075).fill({color:COLORS.accent}).stroke({color:COLORS.paper,width:Math.max(1,s*.025)});g.moveTo(p.x+Math.cos(-2.5)*s*.44,p.y+Math.sin(-2.5)*s*.44).arc(p.x,p.y,s*.44,-2.5,-.55).stroke({color:COLORS.green,width:Math.max(2,s*.05),alpha:.9});const arrowTip={x:p.x+Math.cos(-.55)*s*.44,y:p.y+Math.sin(-.55)*s*.44};g.poly([arrowTip.x,arrowTip.y,arrowTip.x-s*.13,arrowTip.y-s*.01,arrowTip.x-s*.035,arrowTip.y+s*.1]).fill({color:COLORS.green});this.label(`part-${part.id}`,'CAM',{x:p.x,y:p.y+s*.43},s*.13)}
    if(part.type==='slider'){const v=DIRECTION_VECTOR[part.facing],position=(previous?.linearPosition??part.linearPosition)+(part.linearPosition-(previous?.linearPosition??part.linearPosition))*alpha,head={x:p.x+v.x*s*(position/1000)*TUNING.SLIDER_STROKE_TILES,y:p.y+v.y*s*(position/1000)*TUNING.SLIDER_STROKE_TILES},across={x:-v.y,y:v.x};g.roundRect(p.x-s*.34,p.y-s*.26,s*.68,s*.52,s*.08).fill({color:COLORS.dark});g.moveTo(p.x-across.x*s*.25,p.y-across.y*s*.25).lineTo(p.x-across.x*s*.25+v.x*s*.5,p.y-across.y*s*.25+v.y*s*.5).stroke({color:COLORS.steel,width:s*.045});g.moveTo(p.x+across.x*s*.25,p.y+across.y*s*.25).lineTo(p.x+across.x*s*.25+v.x*s*.5,p.y+across.y*s*.25+v.y*s*.5).stroke({color:COLORS.steel,width:s*.045});g.moveTo(p.x-v.x*s*.2,p.y-v.y*s*.2).lineTo(head.x,head.y).stroke({color,width:s*.13});g.moveTo(head.x-across.x*s*.24,head.y-across.y*s*.24).lineTo(head.x+across.x*s*.24,head.y+across.y*s*.24).stroke({color:COLORS.paper,width:s*.1});this.doubleArrow(g,{x:p.x+across.x*s*.4,y:p.y+across.y*s*.4},v,s*.18,COLORS.green);if(part.fixed)this.label(`part-${part.id}`,'PISTON',{x:p.x-across.x*s*.64,y:p.y-across.y*s*.64},s*.15,COLORS.dark)}
    if(part.type==='lever'){
      const position=(previous?.linearPosition??part.linearPosition)+(part.linearPosition-(previous?.linearPosition??part.linearPosition))*alpha,axis=this.leverAxis(part,position),input={x:p.x-axis.x*s*.44,y:p.y-axis.y*s*.44},output={x:p.x+axis.x*s*.44,y:p.y+axis.y*s*.44}
      g.poly([p.x-s*.2,p.y+s*.3,p.x+s*.2,p.y+s*.3,p.x,p.y+s*.04]).fill({color:COLORS.dark,alpha:.8})
      g.moveTo(input.x,input.y).lineTo(output.x,output.y).stroke({color:COLORS.dark,width:s*.2})
      g.moveTo(input.x,input.y).lineTo(output.x,output.y).stroke({color,width:s*.12})
      g.circle(input.x,input.y,s*.13).fill({color:COLORS.dark});g.circle(input.x,input.y,s*.07).fill({color:COLORS.accent})
      g.circle(output.x,output.y,s*.13).fill({color:COLORS.dark});g.circle(output.x,output.y,s*.07).fill({color:COLORS.blue})
      g.circle(p.x,p.y,s*.18).fill({color:COLORS.dark});g.circle(p.x,p.y,s*.1).fill({color:COLORS.paper});g.circle(p.x,p.y,s*.045).fill({color:COLORS.dark})
    }
    if(part.jamReason)g.circle(p.x+s*.32,p.y-s*.32,s*.12).fill({color:COLORS.accent})
  }

  private movingPin(part:PartState,pin:string,previous:PartState|undefined,alpha:number):Point{const p=this.partCenter(part),s=this.tileSize;if((part.type==='crank'||part.type==='cam')&&pin==='pin'){const angle=this.phase(part,previous,alpha)+part.phaseOffset/TUNING.ANGLE_UNITS*Math.PI*2,radius=part.type==='crank'?TUNING.CRANK_THROW_TILES:.22;return{x:p.x+Math.cos(angle)*s*radius,y:p.y+Math.sin(angle)*s*radius}}const position=(previous?.linearPosition??part.linearPosition)+(part.linearPosition-(previous?.linearPosition??part.linearPosition))*alpha;if(part.type==='slider'){const v=DIRECTION_VECTOR[part.facing];return{x:p.x+v.x*s*(position/1000)*TUNING.SLIDER_STROKE_TILES,y:p.y+v.y*s*(position/1000)*TUNING.SLIDER_STROKE_TILES}}if(part.type==='lever'){const axis=this.leverAxis(part,position),side=pin==='pin'||pin==='output'?1:-1;return{x:p.x+axis.x*s*.44*side,y:p.y+axis.y*s*.44*side}}return p}
  private connectionEnds(connection:ConnectionState,state:SimState,previous:SimState=state,alpha=1):{a:Point;b:Point}|undefined{
    const from=state.parts.find((part)=>part.id===connection.from.partId),to=state.parts.find((part)=>part.id===connection.to.partId),anchorFrom=state.environment.find((entry)=>entry.id===connection.from.partId),anchorTo=state.environment.find((entry)=>entry.id===connection.to.partId)
    let a=from?this.movingPin(from,connection.from.pin,previous.parts.find((part)=>part.id===from.id),alpha):anchorFrom?this.center(anchorFrom.pos):undefined,b=to?this.movingPin(to,connection.to.pin,previous.parts.find((part)=>part.id===to.id),alpha):anchorTo?this.center(anchorTo.pos):undefined
    if(connection.type==='shaft'&&from&&(from.type==='motor'||from.type==='burner'))a=this.axlePort(from);if(connection.type==='shaft'&&to&&(to.type==='motor'||to.type==='burner'))b=this.axlePort(to)
    const nearestEnd=(part:PartState,target:Point):Point=>{const ends=[part.path[0],part.path.at(-1)].filter((point):point is Point=>Boolean(point)).map((point)=>this.center(point));return ends.sort((left,right)=>Math.hypot(left.x-target.x,left.y-target.y)-Math.hypot(right.x-target.x,right.y-target.y))[0]??this.partCenter(part)}
    if(to?.type==='conveyor'&&a)b=nearestEnd(to,a);if(from?.type==='conveyor'&&b)a=nearestEnd(from,b)
    return a&&b?{a,b}:undefined
  }
  private distanceToSegment(point:Point,a:Point,b:Point):number{const dx=b.x-a.x,dy=b.y-a.y,lengthSquared=dx*dx+dy*dy;if(!lengthSquared)return Math.hypot(point.x-a.x,point.y-a.y);const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/lengthSquared)),x=a.x+t*dx,y=a.y+t*dy;return Math.hypot(point.x-x,point.y-y)}
  private connectionAt(point:Point):ConnectionState|undefined{if(!this.state)return;let closest:ConnectionState|undefined,closestDistance=Infinity;for(const connection of this.state.connections){const ends=this.connectionEnds(connection,this.state);if(!ends)continue;const distance=this.distanceToSegment(point,ends.a,ends.b),radius=connection.type==='spring'?Math.max(18,this.tileSize*.48):Math.max(12,this.tileSize*.32);if(distance<=radius&&distance<closestDistance){closest=connection;closestDistance=distance}}return closest}
  private drawConnection(g:Graphics,connection:ConnectionState,state:SimState,previous:SimState,alpha:number):void{
    const ends=this.connectionEnds(connection,state,previous,alpha);if(!ends)return;const {a,b}=ends,selected=connection.id===this.selectedConnectionId,color=selected?COLORS.accent:connection.jamReason?COLORS.accent:connection.active?COLORS.paper:COLORS.steel,widthBoost=selected?1.65:1
    if(connection.type==='shaft'){const dx=b.x-a.x,dy=b.y-a.y,length=Math.max(1,Math.hypot(dx,dy)),ux=dx/length,uy=dy/length,nx=-uy,ny=ux;g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color:COLORS.dark,width:this.tileSize*.17*widthBoost,cap:'round'});g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color,width:this.tileSize*.09*widthBoost,cap:'round'});const shift=connection.active?(state.tick%10)/10*.18:0;for(let t=.12+shift;t<.94;t+=.18){const x=a.x+dx*t,y=a.y+dy*t;g.moveTo(x-nx*this.tileSize*.07-ux*this.tileSize*.035,y-ny*this.tileSize*.07-uy*this.tileSize*.035).lineTo(x+nx*this.tileSize*.07+ux*this.tileSize*.035,y+ny*this.tileSize*.07+uy*this.tileSize*.035).stroke({color:COLORS.dark,width:Math.max(1.5,this.tileSize*.035)})}for(const end of [a,b]){g.circle(end.x,end.y,this.tileSize*.13*widthBoost).fill({color:COLORS.dark});g.circle(end.x,end.y,this.tileSize*.07*widthBoost).fill({color})}}else if(connection.type==='rod'){g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color:COLORS.dark,width:this.tileSize*.15*widthBoost,cap:'round'});g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color,width:this.tileSize*.075*widthBoost,cap:'round'});for(const end of [a,b]){g.circle(end.x,end.y,this.tileSize*.1*widthBoost).fill({color:COLORS.dark});g.circle(end.x,end.y,this.tileSize*.045*widthBoost).fill({color:COLORS.paper})}}
    else{const points:number[]=[];for(let i=0;i<=10;i++){const t=i/10,px=a.x+(b.x-a.x)*t,py=a.y+(b.y-a.y)*t,dx=b.x-a.x,dy=b.y-a.y,len=Math.max(1,Math.hypot(dx,dy)),zig=i===0||i===10?0:(i%2?1:-1)*this.tileSize*.08;points.push(px-dy/len*zig,py+dx/len*zig)}g.poly(points).stroke({color,width:Math.max(2,this.tileSize*.045)*widthBoost})}}

  private drawPort(g:Graphics,p:Point,color:number):void{g.circle(p.x,p.y,this.tileSize*.14).stroke({color:COLORS.paper,width:Math.max(2,this.tileSize*.065),alpha:.95});g.circle(p.x,p.y,this.tileSize*.14).stroke({color,width:Math.max(1,this.tileSize*.035),alpha:.95})}
  private drawAvailablePorts(g:Graphics,state:SimState,previous:SimState,alpha:number):void{
    if(this.selectedTool==='shaft'){for(const part of state.parts){if(!['motor','burner','smallGear','largeGear','crank','cam','conveyor'].includes(part.type))continue;if(part.type==='conveyor'){for(const point of [part.path[0],part.path.at(-1)])if(point)this.drawPort(g,this.center(point),COLORS.blue)}else this.drawPort(g,this.axlePort(part),COLORS.blue)}}
    if(this.selectedTool==='rod'){for(const part of state.parts){if(!['crank','cam','lever','slider'].includes(part.type))continue;const pin=part.type==='slider'?'slide':part.type==='lever'?'input':'pin';this.drawPort(g,this.movingPin(part,pin,previous.parts.find((entry)=>entry.id===part.id),alpha),part.type==='slider'||part.type==='lever'?COLORS.blue:COLORS.accent)}}
    if(this.selectedTool==='spring'){for(const entry of state.environment.filter((environment)=>environment.type==='anchor'))this.drawPort(g,this.center(entry.pos),COLORS.green);for(const part of state.parts.filter((entry)=>entry.type==='slider'||entry.type==='lever'))this.drawPort(g,this.movingPin(part,'input',previous.parts.find((entry)=>entry.id===part.id),alpha),COLORS.blue)}
  }

  private drawEnvironment(g:Graphics,entry:EnvironmentState,state:SimState):void{
    const p=this.center(entry.pos),s=this.tileSize
    if(entry.type==='itemSource'){const v=DIRECTION_VECTOR[entry.facing],across={x:-v.y,y:v.x},material=entry.resource==='fuelPellet'?COLORS.fire:COLORS.blank;g.poly([p.x-across.x*s*.34-v.x*s*.3,p.y-across.y*s*.34-v.y*s*.3,p.x+across.x*s*.34-v.x*s*.3,p.y+across.y*s*.34-v.y*s*.3,p.x+across.x*s*.2+v.x*s*.12,p.y+across.y*s*.2+v.y*s*.12,p.x-across.x*s*.2+v.x*s*.12,p.y-across.y*s*.2+v.y*s*.12]).fill({color:COLORS.steel}).stroke({color:COLORS.dark,width:s*.04});for(let n=-1;n<=1;n++){const c={x:p.x+across.x*n*s*.16-v.x*s*.16,y:p.y+across.y*n*s*.16-v.y*s*.16};entry.resource==='fuelPellet'?g.circle(c.x,c.y,s*.075).fill({color:material}):g.roundRect(c.x-s*.09,c.y-s*.055,s*.18,s*.11,s*.02).fill({color:material})}g.roundRect(p.x-across.x*s*.16+v.x*s*.1,p.y-across.y*s*.16+v.y*s*.1,s*.32,s*.32,s*.03).fill({color:COLORS.dark});this.arrow(g,{x:p.x+v.x*s*.3,y:p.y+v.y*s*.3},{x:p.x+v.x*s*.78,y:p.y+v.y*s*.78},COLORS.green);this.label(`env-${entry.id}`,entry.resource==='fuelPellet'?'FUEL':'BLANKS',{x:p.x-across.x*s*.34,y:p.y-across.y*s*.34},s*.12,COLORS.dark)}
    if(entry.type==='outputBin'){g.poly([p.x-s*.38,p.y-s*.3,p.x+s*.38,p.y-s*.3,p.x+s*.3,p.y+s*.38,p.x-s*.3,p.y+s*.38]).fill({color:COLORS.green,alpha:.2}).stroke({color:COLORS.green,width:s*.08});this.arrow(g,{x:p.x,y:p.y-s*.58},{x:p.x,y:p.y-s*.12},COLORS.green);this.label(`env-${entry.id}`,'OUTPUT',{x:p.x,y:p.y+s*.13},s*.12,COLORS.green)}
    if(entry.type==='rotarySensor'){const sensorColor=entry.active?COLORS.green:COLORS.blue;g.circle(p.x,p.y,s*.35).stroke({color:sensorColor,width:s*.08});g.circle(p.x,p.y,s*.08).fill({color:sensorColor});this.label(`env-${entry.id}`,'ROTARY',{x:p.x,y:p.y+s*.48},s*.1,COLORS.dark)}
    if(entry.type==='timingSensor'){const valveColor=entry.active?COLORS.green:entry.id.includes('a')?COLORS.blue:COLORS.accent;g.roundRect(p.x-s*.3,p.y-s*.38,s*.6,s*.76,s*.08).fill({color:COLORS.dark,alpha:.18});g.moveTo(p.x,p.y-s*.25).lineTo(p.x,p.y+s*.12).stroke({color:valveColor,width:s*.07});g.moveTo(p.x-s*.2,p.y+s*.13).lineTo(p.x+s*.2,p.y+s*.13).stroke({color:valveColor,width:s*.11});for(let y=-.2;y<.08;y+=.08)g.moveTo(p.x-s*.1,p.y+y*s).lineTo(p.x+s*.1,p.y+(y+.04)*s).stroke({color:COLORS.paper,width:s*.035});this.doubleArrow(g,{x:p.x+s*.28,y:p.y}, {x:0,y:1},s*.12,valveColor);this.label(`env-${entry.id}`,entry.id.includes('a')?'INTAKE':'EXHAUST',{x:p.x,y:p.y+s*.31},s*.105,COLORS.dark)}
    if(entry.type==='linearSensor'||entry.type==='weight'){
      const target=entry.partId?state.parts.find((part)=>part.id===entry.partId&&part.type==='slider'):undefined,base=target?this.partCenter(target):p
      if(target){const v=DIRECTION_VECTOR[target.facing],across={x:-v.y,y:v.x},top={x:base.x+v.x*s*(TUNING.SLIDER_STROKE_TILES+.3),y:base.y+v.y*s*(TUNING.SLIDER_STROKE_TILES+.3)},bottom={x:base.x-v.x*s*.22,y:base.y-v.y*s*.22};for(const side of [-1,1])g.moveTo(bottom.x+across.x*s*.28*side,bottom.y+across.y*s*.28*side).lineTo(top.x+across.x*s*.28*side,top.y+across.y*s*.28*side).stroke({color:COLORS.blue,width:s*.06,alpha:.8})}
      else g.roundRect(p.x-s*.38,p.y-s*.38,s*.76,s*.76,s*.08).stroke({color:COLORS.blue,width:s*.08})
    }
    if(entry.type==='pump'){
      const pumpColor=entry.active?COLORS.green:COLORS.blue,fill=Math.max(0,Math.min(1,entry.value/1000))
      g.roundRect(p.x-s*.44,p.y-s*.31,s*.88,s*.62,s*.12).fill({color:COLORS.dark}).stroke({color:pumpColor,width:s*.075})
      g.roundRect(p.x-s*.34,p.y-s*.21,s*.68,s*.42,s*.07).fill({color:pumpColor,alpha:.18})
      g.rect(p.x-s*.31,p.y+s*(.17-.34*fill),s*.62,s*.34*fill).fill({color:pumpColor,alpha:.72})
      g.moveTo(p.x-s*.44,p.y).lineTo(p.x-s*.62,p.y).stroke({color:COLORS.paper,width:s*.12,cap:'round'})
      g.moveTo(p.x+s*.12,p.y-s*.31).lineTo(p.x+s*.12,p.y-s*.55).lineTo(p.x+s*.43,p.y-s*.55).stroke({color:pumpColor,width:s*.09,cap:'round'})
      g.circle(p.x+s*.43,p.y-s*.55,s*.16).fill({color:COLORS.dark}).stroke({color:COLORS.paper,width:s*.035});g.moveTo(p.x+s*.43,p.y-s*.55).lineTo(p.x+s*(.43+.1*fill),p.y-s*(.55+.07*fill)).stroke({color:COLORS.accent,width:s*.035})
      this.label(`env-${entry.id}`,'PUMP',{x:p.x,y:p.y+s*.45},s*.17,COLORS.dark)
    }
    if(entry.type==='anchor'){g.circle(p.x,p.y,s*.19).fill({color:COLORS.dark});g.circle(p.x,p.y,s*.075).fill({color:COLORS.paper});g.circle(p.x,p.y,s*.035).fill({color:COLORS.dark})}if(entry.type==='blocker')g.roundRect(p.x-s*.42,p.y-s*.42,s*.84,s*.84,s*.08).fill({color:COLORS.rock})
  }
  private drawWeight(g:Graphics,entry:EnvironmentState,state:SimState,previous:SimState,alpha:number):void{
    const s=this.tileSize,target=entry.partId?state.parts.find((part)=>part.id===entry.partId&&part.type==='slider'):undefined
    if(target){const before=previous.parts.find((part)=>part.id===target.id),position=(before?.linearPosition??target.linearPosition)+(target.linearPosition-(before?.linearPosition??target.linearPosition))*alpha,v=DIRECTION_VECTOR[target.facing],base=this.partCenter(target),head={x:base.x+v.x*s*(position/1000)*TUNING.SLIDER_STROKE_TILES,y:base.y+v.y*s*(position/1000)*TUNING.SLIDER_STROKE_TILES},center={x:head.x+v.x*s*.14,y:head.y+v.y*s*.14};g.roundRect(center.x-s*.24,center.y-s*.14,s*.48,s*.28,s*.035).fill({color:COLORS.dark}).stroke({color:COLORS.paper,width:s*.025});return}
    const p=this.center(entry.pos),v=DIRECTION_VECTOR[entry.facing],lift=entry.value/1000*s*TUNING.SLIDER_STROKE_TILES;g.rect(p.x-s*.22+v.x*lift,p.y-s*.14+v.y*lift,s*.44,s*.28).fill({color:COLORS.dark})
  }
  private conveyorDeliveryPoint(conveyor:PartState,state:SimState):Point|undefined{
    const end=conveyor.path.at(-1);if(!end)return
    const nearby=(point:Point):boolean=>Math.abs(point.x-end.x)+Math.abs(point.y-end.y)<=1,bin=state.environment.find((entry)=>entry.type==='outputBin'&&nearby(entry.pos));if(bin)return this.center(bin.pos)
    const burner=state.parts.find((part)=>part.type==='burner'&&nearby(part.pos));return burner?this.partCenter(burner):this.center(end)
  }
  private resourcePoint(resource:ResourceState,state:SimState):Point|undefined{
    const location=resource.location
    if(location.kind==='onConveyor'){const conveyor=state.parts.find((part)=>part.id===location.partId),from=conveyor?.path[location.pathIndex];if(!conveyor||!from)return;const next=conveyor.path[location.pathIndex+1],a=this.center(from),b=next?this.center(next):this.conveyorDeliveryPoint(conveyor,state)??a,t=location.progress/TUNING.CONVEYOR_PROGRESS_MAX;return{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}}
    if(location.kind==='ground')return this.center(location.pos)
    const part=state.parts.find((entry)=>entry.id===location.partId);return part?this.partCenter(part):undefined
  }
  private drawResourceGlyph(g:Graphics,resource:ResourceState,p:Point,alpha=1):void{
    const color=resource.type==='fuelPellet'?COLORS.fire:resource.type==='blank'?COLORS.blank:COLORS.green;if(resource.type==='fuelPellet')g.circle(p.x,p.y,this.tileSize*.11).fill({color,alpha});else{g.roundRect(p.x-this.tileSize*.15,p.y-this.tileSize*.105,this.tileSize*.3,this.tileSize*.21,this.tileSize*.03).fill({color,alpha}).stroke({color:COLORS.dark,width:Math.max(1,this.tileSize*.025),alpha});if(resource.type==='stampedPart'){g.circle(p.x,p.y,this.tileSize*.045).fill({color:COLORS.paper,alpha});g.moveTo(p.x-this.tileSize*.11,p.y).lineTo(p.x-this.tileSize*.065,p.y).stroke({color:COLORS.paper,width:this.tileSize*.025,alpha});g.moveTo(p.x+this.tileSize*.065,p.y).lineTo(p.x+this.tileSize*.11,p.y).stroke({color:COLORS.paper,width:this.tileSize*.025,alpha})}}
  }
  private drawResource(g:Graphics,resource:ResourceState,state:SimState,previous:SimState,alpha:number):void{
    const current=this.resourcePoint(resource,state),beforeResource=previous.resources.find((entry)=>entry.id===resource.id),before=beforeResource?this.resourcePoint(beforeResource,previous):undefined;if(!current)return;const p=before?{x:before.x+(current.x-before.x)*alpha,y:before.y+(current.y-before.y)*alpha}:current;this.drawResourceGlyph(g,resource,p)
  }
  private drawDepartingResource(g:Graphics,resource:ResourceState,previous:SimState,state:SimState,alpha:number):void{
    const before=this.resourcePoint(resource,previous),location=resource.location,conveyor=location.kind==='onConveyor'?state.parts.find((part)=>part.id===location.partId):undefined,target=conveyor?this.conveyorDeliveryPoint(conveyor,state):undefined;if(!before||!target)return;this.drawResourceGlyph(g,resource,{x:before.x+(target.x-before.x)*alpha,y:before.y+(target.y-before.y)*alpha},1-alpha*.45)
  }
  private drawSelection(g:Graphics,state:SimState):void{const selected=state.parts.find((part)=>part.id===this.selectedPartId);if(!selected||selected.fixed)return;for(const cell of partFootprint(selected)){const p=this.center(cell),s=this.tileSize;g.roundRect(p.x-s*.47,p.y-s*.47,s*.94,s*.94,s*.12).stroke({color:COLORS.accent,width:Math.max(2,s*.06),alpha:.95})}}
  private drawPreview(g:Graphics):void{if(!this.gestureTiles.length||this.selectedTool==='select')return;const s=this.tileSize,color=COLORS.accent;if(this.selectedTool==='largeGear'&&this.gestureTiles.length===1){const p=this.gestureTiles[0]!;for(const cell of [p,{x:p.x+1,y:p.y},{x:p.x,y:p.y+1},{x:p.x+1,y:p.y+1}]){const c=this.center(cell);g.rect(c.x-s*.48,c.y-s*.48,s*.96,s*.96).fill({color,alpha:.25})}}else for(const tile of this.gestureTiles){const p=this.center(tile);g.circle(p.x,p.y,s*.18).fill({color,alpha:.45})}if(['shaft','rod','spring'].includes(this.selectedTool)&&this.gestureTiles.length>1){const a=this.center(this.gestureTiles[0]!),b=this.center(this.gestureTiles.at(-1)!);g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color,width:s*.08,alpha:.8})}}
}
