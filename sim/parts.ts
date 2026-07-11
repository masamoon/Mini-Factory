import type { PartDescriptor, PartState, PartType, Point } from './types'

export const ROTARY_TYPES: readonly PartType[] = ['motor','burner','smallGear','largeGear','crank','cam','conveyor']
export const ATTACHMENT_TYPES: readonly PartType[] = ['crank','cam']

export function descriptorPoint(part:PartDescriptor):Point{return{x:part.pos[0],y:part.pos[1]}}

export function partFootprint(part:Pick<PartDescriptor,'type'|'pos'|'path'>|Pick<PartState,'type'|'pos'|'path'>):Point[]{
  const pos=Array.isArray(part.pos)?{x:part.pos[0],y:part.pos[1]}:part.pos
  if(part.type==='conveyor')return (part.path??[]).map((point)=>Array.isArray(point)?{x:point[0],y:point[1]}:point)
  if(part.type==='largeGear')return[
    {x:pos.x,y:pos.y},{x:pos.x+1,y:pos.y},{x:pos.x,y:pos.y+1},{x:pos.x+1,y:pos.y+1}
  ]
  return[{...pos}]
}

/** Gear centers and radii in half-tile units, avoiding floating-point contact tests. */
export function gearGeometry(part:Pick<PartState,'type'|'pos'>):{center:Point;radius:number;teeth:number}|undefined{
  if(part.type==='smallGear')return{center:{x:part.pos.x*2+1,y:part.pos.y*2+1},radius:1,teeth:12}
  if(part.type==='largeGear')return{center:{x:part.pos.x*2+2,y:part.pos.y*2+2},radius:2,teeth:24}
  if(part.type==='motor'||part.type==='burner')return{center:{x:part.pos.x*2+1,y:part.pos.y*2+1},radius:1,teeth:12}
  return undefined
}
