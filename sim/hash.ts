import type { SimState } from './types'

/** Stable FNV-1a hash suitable for committed deterministic-state fixtures. */
export function stateHash(state: SimState): string {
  const json = JSON.stringify(state)
  let hash = 0x811c9dc5
  for (let index = 0; index < json.length; index++) {
    hash ^= json.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
