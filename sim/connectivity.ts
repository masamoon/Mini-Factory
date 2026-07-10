import { add, samePoint } from './geometry'
import type { Belt, Direction, Point, SimState } from './types'

export const CARDINAL_DIRECTIONS: readonly Direction[] = ['N','E','S','W']

export function oppositeDirection(direction:Direction):Direction {
  return direction==='N'?'S':direction==='S'?'N':direction==='E'?'W':'E'
}

export function adjacentBelts(state:SimState,position:Point):Belt[] {
  const result:Belt[]=[]
  for(const direction of CARDINAL_DIRECTIONS){
    const point=add(position,direction)
    const belt=state.buildings.find((building):building is Belt=>building.type==='belt'&&samePoint(building.pos,point))
    if(belt)result.push(belt)
  }
  return result.sort((a,b)=>a.id-b.id)
}

export function beltPointsInto(belt:Belt,position:Point):boolean {
  return samePoint(add(belt.pos,belt.facing),position)
}

/** Every visibly inbound adjacent belt is eligible; id order is deterministic. */
export function connectedInputBelts(state:SimState,position:Point):Belt[] {
  return adjacentBelts(state,position).filter((belt)=>beltPointsInto(belt,position))
}

/**
 * Select one stable output. The authored face wins when it has a usable belt;
 * otherwise the first adjacent non-inbound belt is auto-connected.
 */
export function connectedOutputBelt(state:SimState,position:Point,preferredFacing:Direction):Belt|undefined {
  const candidates=adjacentBelts(state,position).filter((belt)=>!beltPointsInto(belt,position))
  const preferredPoint=add(position,preferredFacing)
  return candidates.find((belt)=>samePoint(belt.pos,preferredPoint))??candidates[0]
}

export function directionFromTo(from:Point,to:Point):Direction {
  if(to.x>from.x)return'E'
  if(to.x<from.x)return'W'
  if(to.y>from.y)return'S'
  return'N'
}
