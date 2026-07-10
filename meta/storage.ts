import { TUNING } from '../config'
import type { SimState, SolutionDescriptor, Verb } from '../sim'

const SAVE_KEY = 'mini-factory:saves:v1'
const PROFILE_KEY = 'mini-factory:profile:v1'

export interface LevelSave {
  descriptor: SolutionDescriptor
  state: SimState
  paused: boolean
  simulationSpeed?: 1 | 2 | 4 | 8 | 16
  selectedTool: Verb
  savedAt: number
}

export interface Profile {
  solved: Record<string, { steadyStateRate: number; firstMetrics: { tiles: number; buildings: number; rate: number }; bestMetrics: { tiles: number; buildings: number; rate: number } }>
  unlockedChapter: number
  inventory: Record<string, number>
  lastOpenedAt: number
  gestureGhostSeen: boolean
}

export const DEFAULT_PROFILE: Profile = {
  solved: {}, unlockedChapter: 1, inventory: {}, lastOpenedAt: Date.now(), gestureGhostSeen: false
}

function parse<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback } catch { return fallback }
}

export function loadProfile(): Profile { return parse(PROFILE_KEY, { ...DEFAULT_PROFILE, solved: {}, inventory: {} }) }
export function saveProfile(profile: Profile): void { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)) }
export function loadLevelSave(levelId: string): LevelSave | undefined { return parse<Record<string, LevelSave>>(SAVE_KEY, {})[levelId] }
export function saveLevel(levelId: string, save: LevelSave): void {
  const saves = parse<Record<string, LevelSave>>(SAVE_KEY, {}); saves[levelId] = save; localStorage.setItem(SAVE_KEY, JSON.stringify(saves))
}

export function createDebouncedSave(callback: () => void): () => void {
  let timer = 0
  return () => { window.clearTimeout(timer); timer = window.setTimeout(callback, TUNING.AUTOSAVE_DEBOUNCE_MS) }
}

export function accrueOffline(profile: Profile, now = Date.now()): { total: number; byItem: Record<string, number> } {
  const elapsedSeconds = Math.min(TUNING.OFFLINE_CAP_SECONDS, Math.max(0, Math.trunc((now - profile.lastOpenedAt) / 1000)))
  const byItem: Record<string, number> = {}; let total = 0
  for (const [levelId, solved] of Object.entries(profile.solved)) {
    const item = levelId.startsWith('1.') || levelId.startsWith('2.') ? 'copper plates' : 'circuits'
    const produced = Math.trunc((solved.steadyStateRate * elapsedSeconds) / 60)
    byItem[item] = (byItem[item] ?? 0) + produced; profile.inventory[item] = (profile.inventory[item] ?? 0) + produced; total += produced
  }
  profile.lastOpenedAt = now; saveProfile(profile)
  return { total, byItem }
}

export function recordVictory(profile: Profile, levelId: string, state: SimState): void {
  const metrics = { tiles: state.metrics.tilesUsed, buildings: state.metrics.buildingsUsed, rate: state.metrics.bestRate }
  const existing = profile.solved[levelId]
  profile.solved[levelId] = existing ? {
    ...existing,
    steadyStateRate: Math.max(existing.steadyStateRate, state.goal.steadyStateRate),
    bestMetrics: {
      tiles: Math.min(existing.bestMetrics.tiles, metrics.tiles),
      buildings: Math.min(existing.bestMetrics.buildings, metrics.buildings),
      rate: Math.max(existing.bestMetrics.rate, metrics.rate)
    }
  } : { steadyStateRate: state.goal.steadyStateRate, firstMetrics: metrics, bestMetrics: metrics }
  const chapter = Number(levelId.split('.')[0] ?? 1)
  if (levelId.endsWith('.4')) profile.unlockedChapter = Math.max(profile.unlockedChapter, chapter + 1)
  saveProfile(profile)
}
