import { describe, expect, it } from 'vitest'
import { createInitialState, runTicks, stateHash, validateDescriptor } from '../sim'
import { LEVELS } from '.'
import { REFERENCE_HASHES } from './referenceHashes'
import { CAPSTONE_ALTERNATIVES, REFERENCE_SOLUTIONS } from './referenceSolutions'

describe('v2 campaign',()=>{
  it('contains four four-contract chapters within the portrait board bounds',()=>{expect(LEVELS).toHaveLength(16);for(const level of LEVELS){expect(level.grid.w).toBeLessThanOrEqual(15);expect(level.grid.h).toBeLessThanOrEqual(15);expect(level.contract?.clauses.length).toBeGreaterThan(0)}})
  it('validates and deterministically solves every reference machine',()=>{for(const level of LEVELS){const descriptor=REFERENCE_SOLUTIONS[level.id];expect(validateDescriptor(level,descriptor!),level.id).toEqual([]);const first=runTicks(createInitialState(level,descriptor!),5000),second=runTicks(createInitialState(level,descriptor!),5000);expect(first.goal.victory,level.id).toBe(true);expect(second).toEqual(first);expect(stateHash(first),level.id).toBe(REFERENCE_HASHES[level.id])}},15_000)
  it('keeps three distinct solution layouts for each capstone',()=>{for(const id of ['1.4','2.4','3.4','4.4']){const level=LEVELS.find((entry)=>entry.id===id)!;const alternatives=CAPSTONE_ALTERNATIVES[id]!;expect(alternatives).toHaveLength(3);expect(new Set(alternatives.map((entry)=>JSON.stringify(entry.parts.map((part)=>[part.type,part.pos])))).size).toBe(3);for(const descriptor of alternatives){expect(validateDescriptor(level,descriptor),id).toEqual([]);expect(runTicks(createInitialState(level,descriptor),5000).goal.victory,id).toBe(true)}}})
})
