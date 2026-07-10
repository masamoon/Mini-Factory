import { describe, expect, it } from 'vitest'
import { createInitialState, runTicks, stateHash, validateDescriptor } from '../sim'
import { LEVELS } from '.'
import { REFERENCE_HASHES } from './referenceHashes'
import { classifyCrosswinds, REFERENCE_SOLUTIONS } from './referenceSolutions'

describe('authored levels',()=>{
  it('keeps every board within the miniature bounds',()=>{for(const level of LEVELS){expect(level.grid.w).toBeGreaterThanOrEqual(9);expect(level.grid.w).toBeLessThanOrEqual(15);expect(level.grid.h).toBeLessThanOrEqual(15);expect(level.teaches.length).toBeGreaterThan(3)}})
  it('has a structurally valid committed descriptor for every level',()=>{for(const level of LEVELS){const descriptor=REFERENCE_SOLUTIONS[level.id];expect(descriptor,level.id).toBeDefined();expect(validateDescriptor(level,descriptor!),level.id).toEqual([])}})
  it('solves every committed reference deterministically within 5,000 ticks',()=>{for(const level of LEVELS){const first=runTicks(createInitialState(level,REFERENCE_SOLUTIONS[level.id]!),5000);const second=runTicks(createInitialState(level,REFERENCE_SOLUTIONS[level.id]!),5000);expect(first.goal.victory,`${level.id} best rate ${first.metrics.bestRate}, leaks ${first.metrics.leaks}`).toBe(true);expect(second).toEqual(first);expect(stateHash(first),level.id).toBe(REFERENCE_HASHES[level.id])}})
})

describe('Crosswinds classifier',()=>{
  it('labels the three solution schools',()=>{
    expect(classifyCrosswinds({v:1,levelId:'3.4',placements:[{type:'arm',pos:[4,2],program:[[[4,3],[5,2]]]},{type:'launcher',pos:[5,2],landingTile:[10,3]}]})).toBe('timing')
    expect(classifyCrosswinds({v:1,levelId:'3.4',placements:[{type:'launcher',pos:[5,2],landingTile:[10,5]}]})).toBe('aim-off')
    expect(classifyCrosswinds({v:1,levelId:'3.4',placements:[{type:'arm',pos:[5,3]},{type:'arm',pos:[8,3]}]})).toBe('ground')
  })
})
