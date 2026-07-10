import { TUNING } from './config'
import { chebyshev, inArmReach, pointKey } from './geometry'
import type {
  Building, Catcher, Direction, Fan, FixedDescriptor, ItemType, LevelDefinition,
  Machine, PlacementDescriptor, Point, SimState, SolutionDescriptor
} from './types'

const ITEM_MASS: Record<ItemType, number> = {
  copperOre: 2, copperPlate: 3, circuit: 1, tinOre: 1,
  moltenCopper: 2, emptyMold: 1, castPart: 3
}

export function itemMass(type: ItemType): number { return ITEM_MASS[type] }

function facing(value: Direction | undefined): Direction { return value ?? 'E' }

function fixedBuilding(id: number, descriptor: FixedDescriptor): Building {
  const pos = { x: descriptor.pos[0], y: descriptor.pos[1] }
  const base = { id, pos, facing: facing(descriptor.facing), fixed: true }
  switch (descriptor.type) {
    case 'oreNode': return { ...base, type: 'oreNode', itemType: descriptor.item ?? 'copperOre', cooldown: 0, patternIndex: 0 }
    case 'outputPad': return {
      ...base, type: 'outputPad', itemType: descriptor.item ?? 'copperOre', goalPerMin: descriptor.goalPerMin ?? 0,
      countGoal: descriptor.countGoal, deliveryTicks: [], totalDelivered: 0, bestRate: 0
    }
    case 'smelter':
    case 'assembler': return machine(id, descriptor.type, pos, facing(descriptor.facing), true)
    case 'fan': return {
      ...base, type: 'fan', pulsePhase: descriptor.pulsePhase ?? 0,
      periodTicks: descriptor.periodTicks ?? TUNING.FAN_ACTIVE_TICKS + TUNING.FAN_INACTIVE_TICKS,
      activeTicks: descriptor.activeTicks ?? TUNING.FAN_ACTIVE_TICKS,
      pulseStrength: TUNING.FAN_PULSE_STRENGTH
    }
  }
}

function machine(id: number, type: 'smelter' | 'assembler', pos: Point, direction: Direction, fixed: boolean): Machine {
  return {
    id, type, pos, facing: direction, fixed, input: [], output: [], workTimer: 0,
    completedCycles: 0, starvedTicks: 0, blockedTicks: 0, recentCycleTicks: []
  }
}

function placementBuilding(id: number, descriptor: PlacementDescriptor): Building {
  const pos = { x: descriptor.pos[0], y: descriptor.pos[1] }
  const direction = facing(descriptor.facing)
  switch (descriptor.type) {
    case 'belt': return { id, type: 'belt', pos, facing: direction, fixed: false, mergeCursor: 0 }
    case 'smelter':
    case 'assembler': return machine(id, descriptor.type, pos, direction, false)
    case 'arm': return {
      id, type: 'arm', pos, facing: direction, fixed: false,
      program: (descriptor.program ?? []).map(([source, target]) => ({
        source: { x: source[0], y: source[1] }, target: { x: target[0], y: target[1] }
      })),
      programIndex: 0, phaseOffset: descriptor.phaseOffset ?? 0, stalled: false, idleBeats: 0
    }
    case 'launcher': return {
      id, type: 'launcher', pos, facing: direction, fixed: false, input: [], cooldown: 0,
      landingTile: descriptor.landingTile ? { x: descriptor.landingTile[0], y: descriptor.landingTile[1] } : pos
    }
    case 'catcher': return { id, type: 'catcher', pos, facing: direction, fixed: false, buffer: [] } satisfies Catcher
    case 'fan': return {
      id, type: 'fan', pos, facing: direction, fixed: false, pulsePhase: 0,
      periodTicks: TUNING.FAN_ACTIVE_TICKS + TUNING.FAN_INACTIVE_TICKS,
      activeTicks: TUNING.FAN_ACTIVE_TICKS, pulseStrength: TUNING.FAN_PULSE_STRENGTH
    } satisfies Fan
  }
}

export function validateDescriptor(level: LevelDefinition, descriptor: SolutionDescriptor): string[] {
  const errors: string[] = []
  if (descriptor.v !== 1) errors.push('Unsupported solution version')
  if (descriptor.levelId !== level.id) errors.push('Solution belongs to another level')
  const occupied = new Set(level.fixed.map((entry) => pointKey({ x: entry.pos[0], y: entry.pos[1] })))
  const blocked = new Set(level.terrain.filter((entry) => entry.type === 'rock').flatMap((entry) => entry.tiles.map(([x, y]) => `${x},${y}`)))
  for (const placement of descriptor.placements) {
    const point = { x: placement.pos[0], y: placement.pos[1] }
    const key = pointKey(point)
    if (point.x < 0 || point.y < 0 || point.x >= level.grid.w || point.y >= level.grid.h) errors.push(`Placement outside board at ${key}`)
    if (occupied.has(key) || blocked.has(key)) errors.push(`Blocked placement at ${key}`)
    if (!level.allowedVerbs.includes(placement.type as never) && placement.type !== 'smelter' && placement.type !== 'assembler') errors.push(`${placement.type} is locked`)
    if (placement.type === 'belt' && level.terrain.some((terrain) => terrain.type === 'chasm' && terrain.tiles.some(([x, y]) => x === point.x && y === point.y))) errors.push(`Belt cannot cross chasm at ${key}`)
    if (placement.type === 'launcher' && placement.landingTile && chebyshev(point, { x: placement.landingTile[0], y: placement.landingTile[1] }) > TUNING.LAUNCHER_RANGE) errors.push(`Launcher range exceeded at ${key}`)
    if (placement.type === 'arm') {
      if ((placement.program?.length ?? 0) > TUNING.ARM_MAX_PROGRAM) errors.push(`Arm program too long at ${key}`)
      for (const pair of placement.program ?? []) {
        if (!inArmReach(point, { x: pair[0][0], y: pair[0][1] }) || !inArmReach(point, { x: pair[1][0], y: pair[1][1] })) errors.push(`Arm target out of reach at ${key}`)
      }
    }
    occupied.add(key)
  }
  return errors
}

export function createInitialState(level: LevelDefinition, descriptor: SolutionDescriptor = { v: 1, levelId: level.id, placements: [] }): SimState {
  const errors = validateDescriptor(level, descriptor)
  if (errors.length) throw new Error(errors.join('; '))
  let nextEntityId = 1
  const buildings: Building[] = []
  for (const fixed of level.fixed) buildings.push(fixedBuilding(nextEntityId++, fixed))
  for (const placement of descriptor.placements) buildings.push(placementBuilding(nextEntityId++, placement))
  buildings.sort((a, b) => a.id - b.id)
  return {
    version: 1, levelId: level.id, tick: 0, width: level.grid.w, height: level.grid.h,
    terrain: level.terrain.flatMap((entry) => entry.tiles.map(([x, y]) => ({ type: entry.type, pos: { x, y } }))),
    buildings, items: [], nextEntityId,
    goal: { achievedTicks: 0, victory: false, steadyStateRate: 0 },
    metrics: {
      leaks: 0, armStalls: 0,
      tilesUsed: descriptor.placements.length,
      buildingsUsed: descriptor.placements.filter((entry) => entry.type !== 'belt').length,
      bestRate: 0
    }
  }
}
