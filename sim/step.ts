import { TUNING } from './config'
import { add, DIRECTION_VECTOR, manhattan, samePoint } from './geometry'
import { gearGeometry, partFootprint, ROTARY_TYPES } from './parts'
import type {
  ClauseStatus, ConnectionState, ContractClause, Direction, EnvironmentState, JamReason,
  PartState, Point, ResourceState, ResourceType, SimState
} from './types'

interface RotaryEdge { a:string; b:string; aToB:(speed:number)=>number; bToA:(speed:number)=>number }
const RESOURCE_MASS:Record<ResourceType,number>={fuelPellet:1,blank:3,stampedPart:4}
const partById=(state:SimState,id:string):PartState|undefined=>state.parts.find((part)=>part.id===id)
const environmentById=(state:SimState,id:string):EnvironmentState|undefined=>state.environment.find((entry)=>entry.id===id)
const normalizedPhase=(phase:number):number=>((phase%TUNING.ANGLE_UNITS)+TUNING.ANGLE_UNITS)%TUNING.ANGLE_UNITS
const triangle=(phase:number):number=>{const p=normalizedPhase(phase);return p<=TUNING.ANGLE_UNITS/2?Math.trunc(p*2000/TUNING.ANGLE_UNITS):Math.trunc((TUNING.ANGLE_UNITS-p)*2000/TUNING.ANGLE_UNITS)}
const sameCell=(a:Point,b:Point):boolean=>a.x===b.x&&a.y===b.y

function rotaryEdges(state:SimState):RotaryEdge[]{
  const edges:RotaryEdge[]=[]
  const gears=state.parts.filter((part)=>gearGeometry(part))
  for(let i=0;i<gears.length;i++)for(let j=i+1;j<gears.length;j++){
    const a=gears[i]!,b=gears[j]!,ga=gearGeometry(a)!,gb=gearGeometry(b)!
    const dx=Math.abs(ga.center.x-gb.center.x),dy=Math.abs(ga.center.y-gb.center.y)
    const target=(ga.radius+gb.radius)**2,actual=dx*dx+dy*dy
    if(Math.abs(actual-target)>1)continue
    edges.push({a:a.id,b:b.id,aToB:(speed)=>-Math.trunc(speed*ga.teeth/gb.teeth),bToA:(speed)=>-Math.trunc(speed*gb.teeth/ga.teeth)})
  }
  for(const part of state.parts.filter((entry)=>entry.mountedOn))edges.push({a:part.mountedOn!,b:part.id,aToB:(speed)=>speed,bToA:(speed)=>speed})
  for(const connection of state.connections.filter((entry)=>entry.type==='shaft')){
    edges.push({a:connection.from.partId,b:connection.to.partId,aToB:(speed)=>speed,bToA:(speed)=>speed})
  }
  for(const conveyor of state.parts.filter((part)=>part.type==='conveyor')){const successor=conveyorSuccessor(state,conveyor);if(successor)edges.push({a:conveyor.id,b:successor.id,aToB:(speed)=>speed,bToA:(speed)=>speed})}
  return edges
}

function consumeFuel(state:SimState):void{
  for(const burner of state.parts.filter((part)=>part.type==='burner')){
    if(burner.fuelTicks>0){burner.fuelTicks--;if(burner.fuelTicks>0)continue}
    const fuelId=burner.buffer.find((id)=>state.resources.find((resource)=>resource.id===id)?.type==='fuelPellet')
    if(!fuelId)continue
    burner.buffer=burner.buffer.filter((id)=>id!==fuelId)
    state.resources=state.resources.filter((resource)=>resource.id!==fuelId)
    burner.fuelTicks=TUNING.FUEL_TICKS
    state.metrics.fuelConsumed++
  }
}

function buildRotaryNetworks(state:SimState):Map<string,string>{
  for(const part of state.parts){part.powered=false;part.speed=0;part.direction=1;part.torqueAvailable=0;part.torqueDemand=0;part.jamReason=undefined}
  for(const connection of state.connections){connection.active=false;connection.jamReason=undefined}
  consumeFuel(state)
  const edges=rotaryEdges(state),rootByPart=new Map<string,string>(),nominalSpeed=new Map<string,number>()
  const sources=state.parts.filter((part)=>part.type==='motor'||part.type==='burner'&&part.fuelTicks>0).sort((a,b)=>a.id.localeCompare(b.id))
  for(const source of sources){
    const speed=source.type==='motor'?TUNING.MOTOR_SPEED:TUNING.BURNER_SPEED
    const torque=source.type==='motor'?TUNING.MOTOR_TORQUE:TUNING.BURNER_TORQUE
    const queue:Array<{id:string;speed:number}>=[{id:source.id,speed}]
    while(queue.length){
      const next=queue.shift()!,part=partById(state,next.id);if(!part||!ROTARY_TYPES.includes(part.type))continue
      const previous=nominalSpeed.get(part.id)
      if(previous!==undefined){
        if(previous!==next.speed){part.jamReason='ratio-conflict';part.speed=0}
        continue
      }
      nominalSpeed.set(part.id,next.speed);rootByPart.set(part.id,source.id);part.powered=true;part.speed=next.speed;part.direction=next.speed<0?-1:1;part.torqueAvailable=torque
      for(const edge of edges){
        if(edge.a===part.id)queue.push({id:edge.b,speed:edge.aToB(next.speed)})
        else if(edge.b===part.id)queue.push({id:edge.a,speed:edge.bToA(next.speed)})
      }
    }
  }
  for(const connection of state.connections.filter((entry)=>entry.type==='shaft'))connection.active=Boolean(partById(state,connection.from.partId)?.powered&&partById(state,connection.to.partId)?.powered)

  const demandByRoot=new Map<string,number>(),supplyByRoot=new Map<string,number>()
  for(const source of sources){const root=rootByPart.get(source.id);if(root)supplyByRoot.set(root,(supplyByRoot.get(root)??0)+(source.type==='motor'?TUNING.MOTOR_TORQUE:TUNING.BURNER_TORQUE))}
  for(const part of state.parts.filter((entry)=>entry.powered)){
    const root=rootByPart.get(part.id)!;let demand=part.type==='largeGear'?3:part.type==='conveyor'?Math.max(2,part.path.length):2
    if(part.type==='conveyor'){const carriedMass=state.resources.filter((resource)=>resource.location.kind==='onConveyor'&&resource.location.partId===part.id).reduce((sum,resource)=>sum+resource.mass,0);demand+=Math.ceil(carriedMass/TUNING.CONVEYOR_MASS_TORQUE_DIVISOR)}
    demandByRoot.set(root,(demandByRoot.get(root)??0)+demand)
  }
  for(const connection of state.connections.filter((entry)=>entry.type==='rod')){
    const root=rootByPart.get(connection.from.partId);if(!root)continue
    const target=partById(state,connection.to.partId);if(!target)continue
    const load=state.environment.filter((entry)=>(sameCell(entry.pos,target.pos)||sameCell(entry.pos,add(target.pos,target.facing)))&&['weight','pump','pressDie'].includes(entry.type)).reduce((sum,entry)=>sum+entry.load,0)
    demandByRoot.set(root,(demandByRoot.get(root)??0)+Math.max(2,load))
  }
  for(const [root,demand] of demandByRoot){
    const supply=supplyByRoot.get(root)??0
    const network=state.parts.filter((part)=>rootByPart.get(part.id)===root)
    const conflict=network.some((part)=>part.jamReason==='ratio-conflict')
    let multiplier=1000
    if(conflict||demand>=supply)multiplier=0
    else if(demand>supply/2)multiplier=Math.max(80,Math.trunc((supply-demand)*2000/supply))
    for(const part of network){
      part.torqueAvailable=supply;part.torqueDemand=demand
      if(multiplier===0){part.speed=0;part.jamReason=part.jamReason??'overloaded'}
      else part.speed=Math.trunc((nominalSpeed.get(part.id)??0)*multiplier/1000)
    }
    if(multiplier===0){const ids=new Set(network.map((part)=>part.id)),reason:JamReason=conflict?'ratio-conflict':'overloaded';for(const connection of state.connections.filter((entry)=>ids.has(entry.from.partId)||ids.has(entry.to.partId))){connection.active=false;connection.jamReason=connection.jamReason??reason}}
  }
  return rootByPart
}

function signalFor(part:PartState):number|undefined{
  if(part.type==='crank')return triangle(part.phase+part.phaseOffset)
  if(part.type==='cam')return triangle(part.phase+part.phaseOffset)>620?1000:0
  if(part.type==='slider'||part.type==='lever')return part.linearPosition
  return undefined
}

/** Exact inline slider-crank displacement, normalized to the piston's full stroke. */
function sliderCrankSignal(crank:PartState,slider:PartState):number{
  const angle=(crank.phase+crank.phaseOffset)/TUNING.ANGLE_UNITS*Math.PI*2
  const axis=DIRECTION_VECTOR[slider.facing],dx=slider.pos.x-crank.pos.x,dy=slider.pos.y-crank.pos.y
  const centerDistance=dx*axis.x+dy*axis.y,throwRadius=TUNING.CRANK_THROW_TILES
  const pinAlong=(Math.cos(angle)*axis.x+Math.sin(angle)*axis.y)*throwRadius
  const pinPerpendicularSquared=Math.max(0,throwRadius*throwRadius-pinAlong*pinAlong)
  const rodLength=centerDistance+throwRadius
  const extension=pinAlong-centerDistance+Math.sqrt(Math.max(0,rodLength*rodLength-pinPerpendicularSquared))
  return Math.max(0,Math.min(1000,Math.round(extension/TUNING.SLIDER_STROKE_TILES*1000)))
}

function markNetworkJam(state:SimState,rootByPart:Map<string,string>,sourceId:string,reason:JamReason):void{
  const root=rootByPart.get(sourceId);if(!root)return
  for(const part of state.parts.filter((entry)=>rootByPart.get(entry.id)===root)){part.speed=0;part.jamReason=reason}
}

function advanceKinematics(state:SimState,rootByPart:Map<string,string>):void{
  for(const part of state.parts){part.previousLinearPosition=part.linearPosition;if(part.powered&&part.speed)part.phase=normalizedPhase(part.phase+part.speed)}
  const driven=new Map<string,number>()
  for(let pass=0;pass<state.parts.length;pass++)for(const connection of state.connections.filter((entry)=>entry.type==='rod')){
    const from=partById(state,connection.from.partId),to=partById(state,connection.to.partId);if(!from||!to)continue
    const signal=signalFor(from);if(signal===undefined||(!from.powered&&from.type!=='slider'&&from.type!=='lever'))continue
    const desired=from.type==='crank'&&to.type==='slider'?sliderCrankSignal(from,to):to.type==='lever'?1000-signal:signal,existing=driven.get(to.id)
    if(existing!==undefined&&Math.abs(existing-desired)>80){connection.jamReason='collision';markNetworkJam(state,rootByPart,from.id,'collision');continue}
    driven.set(to.id,desired);to.powered=true;to.linearPosition=desired;connection.active=true
  }
  for(const connection of state.connections.filter((entry)=>entry.type==='spring')){
    const target=[connection.from.partId,connection.to.partId].map((id)=>partById(state,id)).find((part)=>part?.type==='slider'||part?.type==='lever')
    if(target&&!driven.has(target.id)){target.linearPosition=Math.max(0,target.linearPosition-120);connection.active=true}
  }
  for(const part of state.parts.filter((entry)=>entry.type==='slider'||entry.type==='lever'))if(part.previousLinearPosition>760&&part.linearPosition<=240)part.completedCycles++

  const moving=state.parts.filter((part)=>part.type==='slider'&&part.powered&&part.linearPosition>500)
  for(const slider of moving){
    const end=add(slider.pos,slider.facing)
    const blocked=state.terrain.some((point)=>samePoint(point,end))||state.environment.some((entry)=>entry.type==='blocker'&&samePoint(entry.pos,end))
    if(blocked){slider.jamReason='blocked';markNetworkJam(state,rootByPart,state.connections.find((entry)=>entry.type==='rod'&&entry.to.partId===slider.id)?.from.partId??'','blocked')}
  }
  for(let i=0;i<moving.length;i++)for(let j=i+1;j<moving.length;j++){
    const a=moving[i]!,b=moving[j]!
    if(samePoint(add(a.pos,a.facing),add(b.pos,b.facing))){a.jamReason='collision';b.jamReason='collision';markNetworkJam(state,rootByPart,state.connections.find((entry)=>entry.to.partId===a.id)?.from.partId??'','collision');markNetworkJam(state,rootByPart,state.connections.find((entry)=>entry.to.partId===b.id)?.from.partId??'','collision')}
  }
}

function createResource(state:SimState,type:ResourceType,location:ResourceState['location']):void{
  state.resources.push({id:`r${state.nextResourceId++}`,type,mass:RESOURCE_MASS[type],location})
}

function conveyorExitCell(conveyor:PartState):Point|undefined{
  const end=conveyor.path.at(-1);if(!end)return
  const previous=conveyor.path.at(-2);if(previous)return{x:end.x+Math.sign(end.x-previous.x),y:end.y+Math.sign(end.y-previous.y)}
  return add(end,conveyor.facing)
}

function conveyorSuccessor(state:SimState,conveyor:PartState):PartState|undefined{
  const exit=conveyorExitCell(conveyor);return exit?state.parts.find((part)=>part.id!==conveyor.id&&part.type==='conveyor'&&part.path[0]&&samePoint(part.path[0],exit)):undefined
}

function spawnResources(state:SimState):void{
  for(const source of state.environment.filter((entry)=>entry.type==='itemSource'&&entry.resource)){
    if(source.cooldown>0){source.cooldown--;continue}
    const output=add(source.pos,source.facing),conveyor=state.parts.find((part)=>part.type==='conveyor'&&part.path[0]&&samePoint(part.path[0],output))
    const onLine=conveyor?state.resources.filter((resource)=>resource.location.kind==='onConveyor'&&resource.location.partId===conveyor.id):[]
    if(conveyor&&onLine.length<8&&!onLine.some((resource)=>resource.location.kind==='onConveyor'&&resource.location.pathIndex===0&&resource.location.progress<4)){
      createResource(state,source.resource!,{kind:'onConveyor',partId:conveyor.id,pathIndex:0,progress:0});source.cooldown=source.periodTicks
    }
  }
}

function landResource(state:SimState,resource:ResourceState,conveyor:PartState):boolean{
  const end=conveyor.path.at(-1)!;const burner=state.parts.find((part)=>part.type==='burner'&&manhattan(part.pos,end)<=1)
  if(resource.type==='fuelPellet'&&burner){if(burner.buffer.length>=4)return false;burner.buffer.push(resource.id);resource.location={kind:'buffer',partId:burner.id};return true}
  const bin=state.environment.find((entry)=>entry.type==='outputBin'&&manhattan(entry.pos,end)<=1)
  if(bin){bin.delivered[resource.type]++;state.resources=state.resources.filter((entry)=>entry.id!==resource.id);return true}
  const successor=conveyorSuccessor(state,conveyor);if(successor){resource.location={kind:'onConveyor',partId:successor.id,pathIndex:0,progress:0};return true}
  resource.location={kind:'ground',pos:{...end}};return true
}

function moveResources(state:SimState):void{
  spawnResources(state)
  const order=new Map(state.resources.map((resource,index)=>[resource.id,index])),position=(resource:ResourceState):number=>resource.location.kind==='onConveyor'?resource.location.pathIndex*TUNING.CONVEYOR_PROGRESS_MAX+resource.location.progress:-1
  for(const resource of [...state.resources]){
    if(resource.location.kind!=='onConveyor')continue
    const conveyor=partById(state,resource.location.partId);if(!conveyor||conveyor.type!=='conveyor'||!conveyor.powered||conveyor.jamReason)continue
    const currentPoint=conveyor.path[resource.location.pathIndex]
    if(resource.type==='blank'&&currentPoint&&state.environment.some((entry)=>entry.type==='pressDie'&&samePoint(entry.pos,currentPoint)))continue
    const movement=Math.max(1,Math.trunc(Math.abs(conveyor.speed)/12)),currentPosition=position(resource),projectedPosition=currentPosition+movement,rank=order.get(resource.id)??0
    const blockedByCargo=state.resources.some((other)=>other.id!==resource.id&&other.location.kind==='onConveyor'&&other.location.partId===conveyor.id&&(position(other)>currentPosition||position(other)===currentPosition&&(order.get(other.id)??0)<rank)&&position(other)-projectedPosition<TUNING.CONVEYOR_ITEM_SPACING)
    if(blockedByCargo)continue
    resource.location.progress+=movement
    if(resource.location.progress<TUNING.CONVEYOR_PROGRESS_MAX)continue
    resource.location.progress=0
    if(resource.location.pathIndex<conveyor.path.length-1)resource.location.pathIndex++
    else landResource(state,resource,conveyor)
  }
}

function updateEnvironment(state:SimState):void{
  for(const environment of state.environment){
    const wasActive=environment.active;environment.active=false
    const rotary=state.parts.find((part)=>part.powered&&ROTARY_TYPES.includes(part.type)&&partFootprint(part).some((point)=>samePoint(point,environment.pos)))
    const linear=state.parts.find((part)=>(part.type==='slider'||part.type==='lever')&&(!environment.partId||part.id===environment.partId)&&(samePoint(part.pos,environment.pos)||part.type==='slider'&&samePoint(add(part.pos,part.facing),environment.pos)))
    if(environment.type==='rotarySensor'&&rotary){environment.active=!rotary.jamReason;environment.value+=rotary.speed}
    if((environment.type==='linearSensor'||environment.type==='weight')&&linear){environment.active=environment.type==='linearSensor'?linear.linearPosition>750:linear.powered&&!linear.jamReason;environment.value=linear.linearPosition;if(environment.type==='linearSensor'&&environment.active&&!wasActive)environment.cycles++}
    if(environment.type==='timingSensor'&&linear){environment.active=linear.linearPosition>750;if(environment.active&&!wasActive){environment.cycles++;environment.lastTriggerTick=state.tick;state.goal.sequence.push({sensorId:environment.id,tick:state.tick})}}
    if(environment.type==='timingSensor'&&rotary&&rotary.type==='cam'){environment.active=signalFor(rotary)!>750;if(environment.active&&!wasActive){environment.cycles++;environment.lastTriggerTick=state.tick;state.goal.sequence.push({sensorId:environment.id,tick:state.tick})}}
    if(environment.type==='pump'&&linear){
      environment.active=linear.linearPosition>720
      environment.value=Math.max(0,Math.min(1000,environment.value+(environment.active?environment.pressure*70:-8)))
      if(environment.active&&!wasActive)environment.cycles++
    }
    const pressSlider=environment.type==='pressDie'?state.parts.find((part)=>part.type==='slider'&&(samePoint(part.pos,environment.pos)||samePoint(add(part.pos,part.facing),environment.pos))):undefined
    if(environment.type==='pressDie'&&pressSlider&&pressSlider.linearPosition>780&&pressSlider.previousLinearPosition<=780){
      const resource=state.resources.find((entry)=>{if(entry.type!=='blank'||entry.location.kind!=='onConveyor')return false;const conveyor=partById(state,entry.location.partId);return Boolean(conveyor?.path[entry.location.pathIndex]&&samePoint(conveyor.path[entry.location.pathIndex]!,environment.pos))})
      if(resource){resource.type='stampedPart';resource.mass=RESOURCE_MASS.stampedPart;state.goal.processed++}
    }
  }
  state.goal.sequence=state.goal.sequence.slice(-80)
}

function previousStatus(state:SimState,id:string):ClauseStatus|undefined{return state.goal.clauses.find((entry)=>entry.id===id)}
function sequenceCycles(state:SimState,clause:Extract<ContractClause,{kind:'sequence'}>):number{
  let expected=0,cycles=0,lastTick=-Infinity
  for(const event of state.goal.sequence){
    if(event.sensorId!==clause.sensorIds[expected])continue
    if(expected>0&&event.tick-lastTick>20+clause.toleranceTicks){expected=event.sensorId===clause.sensorIds[0]?1:0;lastTick=event.tick;continue}
    lastTick=event.tick;expected++
    if(expected===clause.sensorIds.length){cycles++;expected=0}
  }
  return cycles
}

function clauseStatus(state:SimState,clause:ContractClause):ClauseStatus{
  const previous=previousStatus(state,clause.id)
  if(clause.kind==='rotate'){
    const sensor=environmentById(state,clause.sensorId),turns=Math.trunc(Math.abs(sensor?.value??0)/TUNING.ANGLE_UNITS),directionOk=!clause.direction||Math.sign(sensor?.value??0)===clause.direction
    return{id:clause.id,current:Math.min(turns,clause.turns),target:clause.turns,met:turns>=clause.turns&&directionOk,label:'Rotary sensor turns'}
  }
  if(clause.kind==='lift'){
    const sensor=environmentById(state,clause.sensorId),holding=(sensor?.value??0)>=clause.position?(previous?.current??0)+1:0
    return{id:clause.id,current:Math.min(holding,clause.holdTicks),target:clause.holdTicks,met:holding>=clause.holdTicks,label:'Hold guided load'}
  }
  if(clause.kind==='liftCycles'){
    const sensor=environmentById(state,clause.sensorId),current=sensor?.cycles??0
    return{id:clause.id,current:Math.min(current,clause.count),target:clause.count,met:current>=clause.count,label:'Completed lifts'}
  }
  if(clause.kind==='strokes'){
    const sensor=environmentById(state,clause.sensorId),current=sensor?.cycles??state.parts.find((part)=>samePoint(part.pos,sensor?.pos??{x:-1,y:-1}))?.completedCycles??0
    return{id:clause.id,current:Math.min(current,clause.count),target:clause.count,met:current>=clause.count,label:'Piston cycles'}
  }
  if(clause.kind==='pump'){
    const pump=environmentById(state,clause.pumpId),ready=(pump?.cycles??0)>=clause.cycles&&(pump?.value??0)>=clause.pressure,current=clause.holdTicks?(ready?(previous?.current??0)+1:0):(pump?.cycles??0),target=clause.holdTicks??clause.cycles
    return{id:clause.id,current:Math.min(current,target),target,met:current>=target,label:'Hold pump pressure'}
  }
  if(clause.kind==='sequence'){const current=sequenceCycles(state,clause);return{id:clause.id,current:Math.min(current,clause.cycles),target:clause.cycles,met:current>=clause.cycles,label:'Valve timing'}}
  if(clause.kind==='process')return{id:clause.id,current:Math.min(state.goal.processed,clause.count),target:clause.count,met:state.goal.processed>=clause.count,label:'Parts stamped'}
  if(clause.kind==='deliver'){const current=environmentById(state,clause.binId)?.delivered[clause.resource]??0;return{id:clause.id,current:Math.min(current,clause.count),target:clause.count,met:current>=clause.count,label:'Parts delivered'}}
  const sensor=environmentById(state,clause.sensorId),current=sensor?.active?(previous?.current??0)+1:0
  return{id:clause.id,current:Math.min(current,clause.ticks),target:clause.ticks,met:current>=clause.ticks,label:'Continuous output'}
}

function evaluateContract(state:SimState):void{
  if(!state.contract||state.goal.victory)return
  state.goal.clauses=state.contract.clauses.map((clause)=>clauseStatus(state,clause))
  if(!state.goal.victory&&state.goal.clauses.length>0&&state.goal.clauses.every((clause)=>clause.met)){state.goal.victory=true;state.goal.victoryTick=state.tick+1;state.metrics.completionTicks=state.tick+1}
}

export function step(previous:SimState):SimState{
  const state=structuredClone(previous)
  const roots=buildRotaryNetworks(state)
  advanceKinematics(state,roots)
  moveResources(state)
  updateEnvironment(state)
  evaluateContract(state)
  if(state.parts.some((part)=>part.jamReason))state.metrics.jamTicks++
  state.tick++
  return state
}

export function runTicks(initial:SimState,ticks:number):SimState{let state=initial;for(let index=0;index<ticks;index++)state=step(state);return state}
