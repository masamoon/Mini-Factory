import { createInitialState, runTicks, stateHash, type LevelDefinition, type SolutionDescriptor } from '../sim'

export interface ClaimedMetrics { tiles: number; buildings: number; rate: number }
export interface ValidationResult { accepted: boolean; reason?: string; metrics?: ClaimedMetrics; stateHash?: string }

/** Shared by tests and the Supabase edge entrypoint. Never accepts client scores on trust. */
export function validateSubmission(level: LevelDefinition, descriptor: SolutionDescriptor, claimed: ClaimedMetrics, maxTicks = 20_000): ValidationResult {
  let state
  try { state = createInitialState(level, descriptor) } catch (error) { return { accepted: false, reason: error instanceof Error ? error.message : 'Invalid descriptor' } }
  for (let index = 0; index < maxTicks && !state.goal.victory; index++) state = runTicks(state, 1)
  if (!state.goal.victory) return { accepted: false, reason: 'Descriptor did not reach victory' }
  const metrics = { tiles: state.metrics.tilesUsed, buildings: state.metrics.buildingsUsed, rate: state.metrics.bestRate }
  if (metrics.tiles !== claimed.tiles || metrics.buildings !== claimed.buildings || metrics.rate !== claimed.rate) return { accepted: false, reason: 'Claimed metrics do not match deterministic replay', metrics }
  return { accepted: true, metrics, stateHash: stateHash(state) }
}
