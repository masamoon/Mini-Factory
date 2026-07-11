import { describe,expect,it } from 'vitest'
import { getLevel } from '../levels'
import { REFERENCE_SOLUTIONS } from '../levels/referenceSolutions'
import { createInitialState,runTicks } from '../sim'
import { validateSubmission } from './validator'

describe('v2 backend validation',()=>{
  it('replays a mechanism and rejects forged optimization metrics',()=>{const level=getLevel('1.1'),descriptor=REFERENCE_SOLUTIONS['1.1']!,state=runTicks(createInitialState(level,descriptor),90),metrics={...state.metrics};expect(validateSubmission(level,descriptor,metrics).accepted).toBe(true);expect(validateSubmission(level,descriptor,{...metrics,partCount:99})).toMatchObject({accepted:false,reason:'Claimed metrics do not match deterministic replay'})})
})
