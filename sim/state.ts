import { TUNING } from './config'
import { ATTACHMENT_TYPES, descriptorPoint, partFootprint, ROTARY_TYPES } from './parts'
import { manhattan, pointKey } from './geometry'
import type {
  ConnectionDescriptor, ConnectionState, Direction, EnvironmentDescriptor, EnvironmentState,
  LevelDefinition, PartDescriptor, PartState, PinRef, ResourceType, SimState, SolutionDescriptor
} from './types'

const RESOURCE_TYPES:ResourceType[]=['fuelPellet','blank','stampedPart']
const direction=(value:Direction|undefined):Direction=>value??'E'

function partState(descriptor:PartDescriptor,fixed:boolean):PartState{
  return{
    id:descriptor.id,type:descriptor.type,pos:descriptorPoint(descriptor),facing:direction(descriptor.facing),
    path:(descriptor.path??[]).map(([x,y])=>({x,y})),mountedOn:descriptor.mountedOn,
    phaseOffset:descriptor.phaseOffset??0,fixed,powered:false,direction:1,speed:0,phase:0,
    torqueAvailable:0,torqueDemand:0,linearPosition:0,previousLinearPosition:0,
    completedCycles:0,fuelTicks:0,buffer:[]
  }
}

function connectionState(descriptor:ConnectionDescriptor):ConnectionState{
  return{id:descriptor.id,type:descriptor.type,from:{...descriptor.from},to:{...descriptor.to},path:(descriptor.path??[]).map(([x,y])=>({x,y})),active:false}
}

function deliveredRecord():Record<ResourceType,number>{return{fuelPellet:0,blank:0,stampedPart:0}}
function environmentState(descriptor:EnvironmentDescriptor):EnvironmentState{
  return{id:descriptor.id,type:descriptor.type,pos:{x:descriptor.pos[0],y:descriptor.pos[1]},facing:direction(descriptor.facing),resource:descriptor.resource,
    periodTicks:descriptor.periodTicks??TUNING.RESOURCE_SPAWN_TICKS,cooldown:0,load:descriptor.load??8,pressure:descriptor.pressure??1,
    partId:descriptor.partId,value:0,cycles:0,delivered:deliveredRecord(),active:false}
}

function inside(level:LevelDefinition,point:{x:number;y:number}):boolean{return point.x>=0&&point.y>=0&&point.x<level.grid.w&&point.y<level.grid.h}
function orthogonalPath(path:[number,number][]):boolean{return path.every((point,index)=>index===0||manhattan({x:point[0],y:point[1]},{x:path[index-1]![0],y:path[index-1]![1]})===1)}
function endpointExists(ref:PinRef,parts:PartDescriptor[],environment:EnvironmentDescriptor[]):boolean{return parts.some((part)=>part.id===ref.partId)||environment.some((entry)=>entry.id===ref.partId)}

export function validateDescriptor(level:LevelDefinition,descriptor:SolutionDescriptor):string[]{
  const errors:string[]=[]
  if(descriptor.v!==2)errors.push('Unsupported solution version')
  if(descriptor.levelId!==level.id)errors.push('Solution belongs to another level')
  const fixtures=level.workshop?(descriptor.fixtures??[]):[]
  if(!level.workshop&&descriptor.fixtures?.length)errors.push('Fixtures are workshop-only')
  const allParts=[...level.fixedParts,...descriptor.parts]
  const allEnvironment=[...level.environment,...fixtures]
  const ids=new Set<string>()
  for(const entry of [...allParts,...allEnvironment,...descriptor.connections]){
    if(!entry.id.trim())errors.push('Every part and connection needs an id')
    if(ids.has(entry.id))errors.push(`Duplicate id ${entry.id}`)
    ids.add(entry.id)
  }
  const rocks=new Set(level.terrain.flatMap((entry)=>entry.tiles.map(([x,y])=>`${x},${y}`)))
  const blockers=new Set(allEnvironment.filter((entry)=>entry.type==='blocker').map((entry)=>`${entry.pos[0]},${entry.pos[1]}`))
  const occupied=new Map<string,string>()
  for(const environment of allEnvironment){
    if(!environment.partId)continue
    const target=allParts.find((part)=>part.id===environment.partId)
    if(!target)errors.push(`${environment.id} targets missing part ${environment.partId}`)
    else if(!['slider','lever','cam'].includes(target.type))errors.push(`${environment.id} targets incompatible part ${environment.partId}`)
  }
  for(const part of allParts){
    if(!level.fixedParts.includes(part)&&!level.workshop&&!level.allowedParts.includes(part.type))errors.push(`${part.type} is locked`)
    if(part.type==='conveyor'){
      if(!part.path?.length)errors.push(`Conveyor ${part.id} needs a path`)
      if(part.path&&!orthogonalPath(part.path))errors.push(`Conveyor ${part.id} path must be orthogonal`)
    }
    if(ATTACHMENT_TYPES.includes(part.type)&&part.mountedOn){
      const mount=allParts.find((entry)=>entry.id===part.mountedOn)
      if(!mount||!['motor','burner','smallGear','largeGear'].includes(mount.type))errors.push(`${part.id} has an invalid rotary mount`)
      else if(!partFootprint(mount).some((point)=>point.x===part.pos[0]&&point.y===part.pos[1]))errors.push(`${part.id} must share an anchor with ${mount.id}`)
    }else for(const point of partFootprint(part)){
      const key=pointKey(point)
      if(!inside(level,point))errors.push(`${part.id} is outside the board`)
      if(rocks.has(key)||blockers.has(key))errors.push(`${part.id} is blocked at ${key}`)
      if(part.type!=='conveyor'){
        const other=occupied.get(key)
        if(other)errors.push(`${part.id} overlaps ${other}`)
        else occupied.set(key,part.id)
      }
    }
  }
  for(const connection of descriptor.connections){
    if(!level.workshop&&!level.allowedParts.includes(connection.type))errors.push(`${connection.type} is locked`)
    if(!endpointExists(connection.from,allParts,allEnvironment)||!endpointExists(connection.to,allParts,allEnvironment))errors.push(`${connection.id} has a missing endpoint`)
    const from=allParts.find((part)=>part.id===connection.from.partId),to=allParts.find((part)=>part.id===connection.to.partId)
    if(connection.type==='shaft'&&(!from||!to||!ROTARY_TYPES.includes(from.type)||!ROTARY_TYPES.includes(to.type)))errors.push(`${connection.id} needs two rotary endpoints`)
    if(connection.type==='rod'&&(!from||!to||!['crank','cam','lever'].includes(from.type)||!['slider','lever'].includes(to.type)))errors.push(`${connection.id} needs a crank, cam, or rocker driving a piston or rocker`)
    if(connection.type==='rod'&&from?.type==='crank'&&to?.type==='slider'){
      const fromPoint=descriptorPoint(from),toPoint=descriptorPoint(to),facing=direction(to.facing)
      const axis=facing==='N'?{x:0,y:-1}:facing==='E'?{x:1,y:0}:facing==='S'?{x:0,y:1}:{x:-1,y:0}
      const dx=toPoint.x-fromPoint.x,dy=toPoint.y-fromPoint.y
      if(dx*axis.y-dy*axis.x!==0||dx*axis.x+dy*axis.y<=0)errors.push(`${connection.id} piston must be in line with and face away from its crank`)
    }
    if(connection.type==='spring'&&!allEnvironment.some((entry)=>entry.id===connection.from.partId&&entry.type==='anchor')&&!allEnvironment.some((entry)=>entry.id===connection.to.partId&&entry.type==='anchor'))errors.push(`${connection.id} needs an anchor`)
    if(from&&to&&manhattan(descriptorPoint(from),descriptorPoint(to))>TUNING.MAX_ROD_REACH&&connection.type!=='shaft')errors.push(`${connection.id} exceeds reach`)
    if(connection.path&&!orthogonalPath(connection.path))errors.push(`${connection.id} path must be orthogonal`)
  }
  for(const resource of RESOURCE_TYPES)void resource
  return errors
}

export function createInitialState(level:LevelDefinition,descriptor:SolutionDescriptor={v:2,levelId:level.id,parts:[],connections:[]}):SimState{
  const errors=validateDescriptor(level,descriptor);if(errors.length)throw new Error(errors.join('; '))
  const parts=[...level.fixedParts.map((part)=>partState(part,true)),...descriptor.parts.map((part)=>partState(part,false))]
  const footprint=new Set(descriptor.parts.flatMap((part)=>partFootprint(part).map(pointKey)))
  for(const connection of descriptor.connections)for(const point of connection.path??[])footprint.add(`${point[0]},${point[1]}`)
  return{
    version:2,levelId:level.id,levelRevision:level.revision,tick:0,width:level.grid.w,height:level.grid.h,
    terrain:level.terrain.flatMap((entry)=>entry.tiles.map(([x,y])=>({x,y}))),parts,
    connections:descriptor.connections.map(connectionState),resources:[],
    environment:[...level.environment,...(level.workshop?(descriptor.fixtures??[]):[])].map(environmentState),nextResourceId:1,
    contract:level.contract,goal:{victory:false,clauses:[],sequence:[],processed:0},
    metrics:{partCount:descriptor.parts.length+descriptor.connections.length,footprint:footprint.size,completionTicks:0,fuelConsumed:0,jamTicks:0}
  }
}
