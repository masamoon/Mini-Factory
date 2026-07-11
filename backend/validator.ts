import { createInitialState, runTicks, stateHash, type LevelDefinition, type SolutionDescriptor } from '../sim'
import type { ScoreMetrics } from '../meta/storage'

export interface ValidationResult { accepted:boolean;reason?:string;metrics?:ScoreMetrics;stateHash?:string }
export function validateSubmission(level:LevelDefinition,descriptor:SolutionDescriptor,claimed:ScoreMetrics,maxTicks=20_000):ValidationResult{
  if(descriptor.v!==2)return{accepted:false,reason:'Only v2 mechanism descriptors are accepted'}
  let state
  try{state=createInitialState(level,descriptor)}catch(error){return{accepted:false,reason:error instanceof Error?error.message:'Invalid descriptor'}}
  for(let index=0;index<maxTicks&&!state.goal.victory;index++)state=runTicks(state,1)
  if(!state.goal.victory)return{accepted:false,reason:'Descriptor did not satisfy the contract'}
  const metrics={...state.metrics}
  if((Object.keys(metrics) as Array<keyof ScoreMetrics>).some((key)=>metrics[key]!==claimed[key]))return{accepted:false,reason:'Claimed metrics do not match deterministic replay',metrics}
  return{accepted:true,metrics,stateHash:stateHash(state)}
}
