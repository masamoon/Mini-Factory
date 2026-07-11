import { describe, expect, it } from 'vitest'
import { extendGridPath, isStationaryLongPress, pathDirection } from './gesturePath'

describe('snapped board gestures',()=>{
  it('fills tiles skipped by a fast release',()=>{
    expect(extendGridPath([{x:1,y:3}],{x:7,y:3})).toEqual([
      {x:1,y:3},{x:2,y:3},{x:3,y:3},{x:4,y:3},{x:5,y:3},{x:6,y:3},{x:7,y:3}
    ])
  })

  it('erases the tail when the player drags backward',()=>{
    expect(extendGridPath([{x:1,y:3},{x:2,y:3},{x:3,y:3},{x:4,y:3}],{x:2,y:3})).toEqual([
      {x:1,y:3},{x:2,y:3}
    ])
  })

  it('keeps the previous heading when sparse events cross both axes',()=>{
    expect(extendGridPath([{x:1,y:1},{x:2,y:1}],{x:4,y:3})).toEqual([
      {x:1,y:1},{x:2,y:1},{x:3,y:1},{x:4,y:1},{x:4,y:2},{x:4,y:3}
    ])
  })

  it('never classifies a slow moving drag as a long press',()=>{
    expect(isStationaryLongPress(900,true,6)).toBe(false)
    expect(isStationaryLongPress(900,false,6)).toBe(false)
    expect(isStationaryLongPress(900,false,1)).toBe(true)
  })

  it('keeps the dragged direction on the final conveyor cell',()=>{
    const east=[{x:1,y:2},{x:2,y:2},{x:3,y:2}],north=[{x:4,y:4},{x:4,y:3},{x:4,y:2}]
    expect(east.map((_,index)=>pathDirection(east,index))).toEqual([{x:1,y:0},{x:1,y:0},{x:1,y:0}])
    expect(north.map((_,index)=>pathDirection(north,index))).toEqual([{x:0,y:-1},{x:0,y:-1},{x:0,y:-1}])
  })
})
