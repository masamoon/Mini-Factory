import { describe, expect, it } from 'vitest'
import { getLevel } from '../levels'
import { REFERENCE_SOLUTIONS } from '../levels/referenceSolutions'
import { createInitialState, runTicks } from '../sim'
import { validateSubmission } from './validator'

describe('leaderboard validation',()=>{
  it('rejects inflated client metrics',()=>{
    const level=getLevel('1.1'),descriptor=REFERENCE_SOLUTIONS['1.1']!
    const actual=runTicks(createInitialState(level,descriptor),1200)
    const result=validateSubmission(level,descriptor,{tiles:actual.metrics.tilesUsed,buildings:actual.metrics.buildingsUsed,rate:actual.metrics.bestRate+999},1200)
    expect(result.accepted).toBe(false);expect(result.reason).toContain('do not match')
  })
})
