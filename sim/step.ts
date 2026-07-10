import { TUNING } from './config'
import { connectedInputBelts, connectedOutputBelt } from './connectivity'
import { add, integerLerp, pointKey, samePoint } from './geometry'
import { itemMass } from './state'
import type {
  Arm, ArmPair, Belt, Building, Catcher, Fan, Item, ItemType, Launcher,
  Machine, OutputPad, Point, SimState
} from './types'

function cloneState(source: SimState): SimState {
  return {
    ...source,
    terrain: source.terrain.map((tile) => ({ ...tile, pos: { ...tile.pos } })),
    buildings: source.buildings.map((building) => {
      const copy = { ...building, pos: { ...building.pos } } as Building
      if (copy.type === 'outputPad') copy.deliveryTicks = [...copy.deliveryTicks]
      if (copy.type === 'smelter' || copy.type === 'assembler') {
        copy.input = [...copy.input]; copy.output = [...copy.output]; copy.recentCycleTicks = [...copy.recentCycleTicks]
      }
      if (copy.type === 'arm') {
        copy.program = copy.program.map((pair) => ({ source: { ...pair.source }, target: { ...pair.target } }))
        if (copy.activePair) copy.activePair = { source: { ...copy.activePair.source }, target: { ...copy.activePair.target } }
      }
      if (copy.type === 'launcher') { copy.input = [...copy.input]; copy.landingTile = { ...copy.landingTile } }
      if (copy.type === 'catcher') copy.buffer = [...copy.buffer]
      return copy
    }),
    items: source.items.map((item) => {
      const location = item.location.kind === 'airborne'
        ? { ...item.location, flight: { ...item.location.flight, start: { ...item.location.flight.start }, target: { ...item.location.flight.target }, lastTile: { ...item.location.flight.lastTile }, crossedFanIds: [...item.location.flight.crossedFanIds] } }
        : { ...item.location }
      return { ...item, location } as Item
    }),
    goal: { ...source.goal }, metrics: { ...source.metrics }
  }
}

function buildingsAt(state: SimState, point: Point): Building[] {
  return state.buildings.filter((building) => samePoint(building.pos, point))
}
function buildingAt(state: SimState, point: Point): Building | undefined { return buildingsAt(state, point)[0] }
function itemById(state: SimState, id: number): Item | undefined { return state.items.find((item) => item.id === id) }
function removeItem(state: SimState, id: number): void { state.items = state.items.filter((item) => item.id !== id) }
function beltAt(state: SimState, point: Point): Belt | undefined {
  const building = buildingAt(state, point)
  return building?.type === 'belt' ? building : undefined
}
function beltItems(state: SimState, point: Point): Item[] {
  return state.items.filter((item) => item.location.kind === 'onBelt' && item.location.tileX === point.x && item.location.tileY === point.y)
}
function beltHasRoom(state: SimState, point: Point, progress = 0): boolean {
  return beltItems(state, point).every((item) => item.location.kind !== 'onBelt' || Math.abs(item.location.progress - progress) >= TUNING.BELT_MIN_SPACING)
}
function nextId(state: SimState): number { return state.nextEntityId++ }
function createItem(state: SimState, type: ItemType, location: Item['location']): Item {
  const item = { id: nextId(state), type, mass: itemMass(type), location }
  state.items.push(item)
  return item
}

function spawnPhase(state: SimState): void {
  for (const node of state.buildings.filter((building) => building.type === 'oreNode').sort((a, b) => a.id - b.id)) {
    if (node.cooldown > 0) { node.cooldown--; continue }
    const outputBelt=connectedOutputBelt(state,node.pos,node.facing)
    if(!outputBelt||!beltHasRoom(state,outputBelt.pos,0))continue
    const target=outputBelt.pos
    const type = node.pattern?.[node.patternIndex % node.pattern.length] ?? node.itemType
    createItem(state, type, { kind: 'onBelt', tileX: target.x, tileY: target.y, progress: 0 })
    node.patternIndex++
    node.cooldown = TUNING.ORE_SPAWN_TICKS - 1
  }
}

function inputCapacity(machine: Machine): number { return machine.type === 'smelter' ? 2 : 4 }
function outputCapacity(_machine: Machine): number { return 2 }
function workTime(machine: Machine): number { return machine.type === 'smelter' ? TUNING.SMELTER_WORK_TICKS : TUNING.ASSEMBLER_WORK_TICKS }
function recipeInput(machine: Machine): { type: ItemType; count: number; output: ItemType } {
  return machine.type === 'smelter'
    ? { type: 'copperOre', count: 1, output: 'copperPlate' }
    : { type: 'copperPlate', count: 2, output: 'circuit' }
}

function pullFromInputBelt(state: SimState, building: Machine | Launcher): void {
  const capacity = building.type === 'launcher' ? 3 : inputCapacity(building)
  if(building.input.length>=capacity)return
  const ready=connectedInputBelts(state,building.pos)
    .flatMap((belt)=>beltItems(state,belt.pos))
    .filter((item)=>item.location.kind==='onBelt'&&item.location.progress>=TUNING.BELT_PROGRESS_MAX)
    .sort((a,b)=>a.id-b.id)[0]
  if(!ready)return
  building.input.push(ready.id)
  ready.location = { kind: 'inBuffer', buildingId: building.id, slotIndex: building.input.length - 1, buffer: 'input' }
}

function emitToOutputBelt(state: SimState, machine: Machine): void {
  if (!machine.output.length) return
  const outputBelt=connectedOutputBelt(state,machine.pos,machine.facing)
  if(!outputBelt||!beltHasRoom(state,outputBelt.pos,0))return
  const target=outputBelt.pos
  const id = machine.output.shift()
  if (id === undefined) return
  const item = itemById(state, id)
  if (item) item.location = { kind: 'onBelt', tileX: target.x, tileY: target.y, progress: 0 }
  machine.output.forEach((itemId, slotIndex) => {
    const buffered = itemById(state, itemId)
    if (buffered) buffered.location = { kind: 'inBuffer', buildingId: machine.id, slotIndex, buffer: 'output' }
  })
}

function machinePhase(state: SimState): void {
  for (const machine of state.buildings.filter((building): building is Machine => building.type === 'smelter' || building.type === 'assembler').sort((a, b) => a.id - b.id)) {
    pullFromInputBelt(state, machine)
    emitToOutputBelt(state, machine)
    const recipe = recipeInput(machine)
    if (machine.workTimer === workTime(machine)) {
      if (machine.output.length < outputCapacity(machine)) {
        const product = createItem(state, recipe.output, { kind: 'inBuffer', buildingId: machine.id, slotIndex: machine.output.length, buffer: 'output' })
        machine.output.push(product.id); machine.workTimer = 0; machine.completedCycles++; machine.recentCycleTicks.push(state.tick)
      } else machine.blockedTicks++
    }
    if (machine.workTimer === 0) {
      const ingredients = machine.input.map((id) => itemById(state, id)).filter((item): item is Item => item?.type === recipe.type)
      if (ingredients.length >= recipe.count) {
        for (const ingredient of ingredients.slice(0, recipe.count)) {
          machine.input = machine.input.filter((id) => id !== ingredient.id); removeItem(state, ingredient.id)
        }
        machine.workTimer = 1; machine.starvedTicks = 0
      } else machine.starvedTicks++
    } else if (machine.workTimer < workTime(machine)) machine.workTimer++
    machine.input.forEach((id, slotIndex) => { const item = itemById(state, id); if (item) item.location = { kind: 'inBuffer', buildingId: machine.id, slotIndex, buffer: 'input' } })
    machine.recentCycleTicks = machine.recentCycleTicks.filter((tick) => tick > state.tick - Math.trunc(TUNING.RATE_WINDOW / 2))
  }
}

function itemAtPickup(state: SimState, point: Point): Item | undefined {
  const beltItem = beltItems(state, point).sort((a, b) => {
    const ap=a.location.kind==='onBelt'?a.location.progress:0,bp=b.location.kind==='onBelt'?b.location.progress:0
    return bp-ap||a.id-b.id
  })[0]
  if (beltItem) return beltItem
  const ground = state.items.filter((item) => item.location.kind === 'onGround' && item.location.tileX === point.x && item.location.tileY === point.y).sort((a, b) => a.id - b.id)[0]
  if (ground) return ground
  const building = buildingAt(state, point)
  if (building?.type === 'smelter' || building?.type === 'assembler') return itemById(state, building.output[0] ?? -1)
  if (building?.type === 'catcher') return itemById(state, building.buffer[0] ?? -1)
  return undefined
}

function detachItem(state: SimState, item: Item): void {
  for (const building of state.buildings) {
    if (building.type === 'smelter' || building.type === 'assembler') { building.input = building.input.filter((id) => id !== item.id); building.output = building.output.filter((id) => id !== item.id) }
    if (building.type === 'launcher') building.input = building.input.filter((id) => id !== item.id)
    if (building.type === 'catcher') building.buffer = building.buffer.filter((id) => id !== item.id)
  }
}

function sweptTiles(arm: Arm, pair: ArmPair): Set<string> {
  return new Set([pointKey(arm.pos), pointKey(pair.source), pointKey(pair.target)])
}

function setsOverlap(a: Set<string>, b: Set<string>): boolean {
  for (const value of a) if (b.has(value)) return true
  return false
}

function canDrop(state: SimState, point: Point): boolean {
  const target = buildingAt(state, point)
  if (!target) return !state.items.some((item) => item.location.kind === 'onGround' && item.location.tileX === point.x && item.location.tileY === point.y)
  if (target.type === 'belt') return beltHasRoom(state, point, 0)
  if (target.type === 'smelter' || target.type === 'assembler') return target.input.length < inputCapacity(target)
  if (target.type === 'launcher') return target.input.length < 3
  if (target.type === 'catcher') return target.buffer.length < TUNING.CATCHER_CAPACITY
  return target.type === 'outputPad'
}

function dropHeld(state: SimState, arm: Arm, point: Point): boolean {
  if (arm.heldItemId === undefined || !canDrop(state, point)) return false
  const item = itemById(state, arm.heldItemId)
  if (!item) return false
  const target = buildingAt(state, point)
  if (!target) item.location = { kind: 'onGround', tileX: point.x, tileY: point.y }
  else if (target.type === 'belt') item.location = { kind: 'onBelt', tileX: point.x, tileY: point.y, progress: 0 }
  else if (target.type === 'smelter' || target.type === 'assembler' || target.type === 'launcher') {
    target.input.push(item.id); item.location = { kind: 'inBuffer', buildingId: target.id, slotIndex: target.input.length - 1, buffer: 'input' }
  } else if (target.type === 'catcher') {
    target.buffer.push(item.id); item.location = { kind: 'inBuffer', buildingId: target.id, slotIndex: target.buffer.length - 1, buffer: 'input' }
  } else if (target.type === 'outputPad') item.location = { kind: 'inBuffer', buildingId: target.id, slotIndex: 0, buffer: 'input' }
  arm.heldItemId = undefined; arm.activePair = undefined; arm.programIndex = (arm.programIndex + 1) % Math.max(1, arm.program.length)
  return true
}

function armPhase(state: SimState): void {
  const arms = state.buildings.filter((building): building is Arm => building.type === 'arm').sort((a, b) => a.id - b.id)
  arms.forEach((arm) => { arm.stalled = false })
  const starters = arms.filter((arm) => ((state.tick + arm.phaseOffset) % TUNING.BEAT_TICKS) === 0 && arm.heldItemId === undefined && arm.program.length)
  const candidates = starters.map((arm) => ({ arm, pair: arm.program[arm.programIndex]!, item: itemAtPickup(state, arm.program[arm.programIndex]!.source) }))
    .filter((entry): entry is { arm: Arm; pair: ArmPair; item: Item } => Boolean(entry.item))
  const collided = new Set<number>()
  for (let i = 0; i < candidates.length; i++) for (let j = i + 1; j < candidates.length; j++) {
    const a = candidates[i]; const b = candidates[j]
    if (a && b && setsOverlap(sweptTiles(a.arm, a.pair), sweptTiles(b.arm, b.pair))) { collided.add(a.arm.id); collided.add(b.arm.id) }
  }
  for (const { arm, pair, item } of candidates) {
    if (collided.has(arm.id)) { arm.stalled = true; arm.idleBeats++; state.metrics.armStalls++; continue }
    detachItem(state, item); item.location = { kind: 'heldByArm', armId: arm.id }; arm.heldItemId = item.id; arm.activePair = pair
  }
  for (const arm of starters) if (!candidates.some((entry) => entry.arm.id === arm.id)) arm.idleBeats++
  for (const arm of arms) {
    const localPhase = (state.tick + arm.phaseOffset) % TUNING.BEAT_TICKS
    if (localPhase === TUNING.BEAT_TICKS - 1 && arm.activePair && !arm.stalled) dropHeld(state, arm, arm.activePair.target)
  }
}

function launcherPhase(state: SimState): void {
  for (const launcher of state.buildings.filter((building): building is Launcher => building.type === 'launcher').sort((a, b) => a.id - b.id)) {
    pullFromInputBelt(state, launcher)
    if (launcher.cooldown > 0) launcher.cooldown--
    if (launcher.cooldown > 0 || !launcher.input.length) continue
    const id = launcher.input.shift()
    if (id === undefined) continue
    const item = itemById(state, id)
    if (!item) continue
    const distance = Math.max(1, Math.max(Math.abs(launcher.landingTile.x - launcher.pos.x), Math.abs(launcher.landingTile.y - launcher.pos.y)))
    item.location = {
      kind: 'airborne', flight: {
        start: { ...launcher.pos }, target: { ...launcher.landingTile }, elapsed: 0,
        duration: distance * TUNING.FLIGHT_TICKS_PER_TILE, crossedFanIds: [], lastTile: { ...launcher.pos }
      }
    }
    launcher.cooldown = TUNING.LAUNCHER_COOLDOWN
  }
}

function fanLane(state: SimState, fan: Fan): Set<string> {
  const result = new Set<string>(); let point = add(fan.pos, fan.facing)
  while (point.x >= 0 && point.y >= 0 && point.x < state.width && point.y < state.height) {
    if (state.terrain.some((tile) => tile.type === 'rock' && samePoint(tile.pos, point)) || buildingAt(state, point)) break
    result.add(pointKey(point)); point = add(point, fan.facing)
  }
  return result
}

function landAirborne(state: SimState, item: Item): void {
  if (item.location.kind !== 'airborne') return
  const point = item.location.flight.target
  const target = buildingAt(state, point)
  if (target?.type === 'catcher' && target.buffer.length < TUNING.CATCHER_CAPACITY) {
    target.buffer.push(item.id); item.location = { kind: 'inBuffer', buildingId: target.id, slotIndex: target.buffer.length - 1, buffer: 'input' }; return
  }
  if (target?.type === 'belt' && beltHasRoom(state, point, 0)) { item.location = { kind: 'onBelt', tileX: point.x, tileY: point.y, progress: 0 }; return }
  if (!target && !state.terrain.some((tile) => tile.type === 'rock' && samePoint(tile.pos, point)) && !state.items.some((other) => other.id !== item.id && other.location.kind === 'onGround' && other.location.tileX === point.x && other.location.tileY === point.y)) {
    item.location = { kind: 'onGround', tileX: point.x, tileY: point.y }; return
  }
  removeItem(state, item.id); state.metrics.leaks++
}

function airbornePhase(state: SimState): void {
  const fans = state.buildings.filter((building): building is Fan => building.type === 'fan').sort((a, b) => a.id - b.id)
  const airborne = state.items.filter((item) => item.location.kind === 'airborne').sort((a, b) => a.id - b.id)
  for (const item of airborne) {
    if (item.location.kind !== 'airborne') continue
    const flight = item.location.flight
    flight.elapsed++
    const current = integerLerp(flight.start, flight.target, flight.elapsed, flight.duration)
    for (const fan of fans) {
      if (flight.crossedFanIds.includes(fan.id) || !fanLane(state, fan).has(pointKey(current)) || samePoint(current, flight.lastTile)) continue
      flight.crossedFanIds.push(fan.id)
      const active = ((state.tick + fan.pulsePhase) % fan.periodTicks) < fan.activeTicks
      const displacement = Math.max(0, fan.pulseStrength - item.mass)
      if (active && displacement) flight.target = add(flight.target, fan.facing, displacement)
    }
    flight.lastTile = current
    if (flight.elapsed >= flight.duration) landAirborne(state, item)
  }
}

function catcherOutputs(state: SimState): void {
  for (const catcher of state.buildings.filter((building): building is Catcher => building.type === 'catcher').sort((a, b) => a.id - b.id)) {
    if (!catcher.buffer.length) continue
    const outputBelt=connectedOutputBelt(state,catcher.pos,catcher.facing)
    if(!outputBelt||!beltHasRoom(state,outputBelt.pos,0))continue
    const target=outputBelt.pos
    const id = catcher.buffer.shift(); if (id === undefined) continue
    const item = itemById(state, id); if (item) item.location = { kind: 'onBelt', tileX: target.x, tileY: target.y, progress: 0 }
  }
}

function beltPhase(state: SimState): void {
  catcherOutputs(state)
  const belts = state.buildings.filter((building): building is Belt => building.type === 'belt').sort((a, b) => a.id - b.id)
  const transferred = new Set<number>()
  const arrivals = new Map<number, Array<{ source: Belt; item: Item }>>()
  for (const source of belts) {
    const target = beltAt(state, add(source.pos, source.facing)); if (!target) continue
    const item = beltItems(state, source.pos).filter((candidate) => candidate.location.kind === 'onBelt' && candidate.location.progress >= TUNING.BELT_PROGRESS_MAX).sort((a, b) => a.id - b.id)[0]
    if (item) { const list = arrivals.get(target.id) ?? []; list.push({ source, item }); arrivals.set(target.id, list) }
  }
  for (const target of belts) {
    const ready = arrivals.get(target.id); if (!ready?.length || !beltHasRoom(state, target.pos, 0)) continue
    ready.sort((a, b) => a.source.id - b.source.id)
    const chosen = ready.find((entry) => entry.source.id > target.mergeCursor) ?? ready[0]
    if (!chosen) continue
    chosen.item.location = { kind: 'onBelt', tileX: target.pos.x, tileY: target.pos.y, progress: 0 }
    target.mergeCursor = chosen.source.id; transferred.add(chosen.item.id)
  }
  for (const belt of belts) {
    const items = beltItems(state, belt.pos).sort((a, b) => {
      const ap = a.location.kind === 'onBelt' ? a.location.progress : 0; const bp = b.location.kind === 'onBelt' ? b.location.progress : 0
      return bp - ap || a.id - b.id
    })
    for (const item of items) {
      if (transferred.has(item.id) || item.location.kind !== 'onBelt' || item.location.progress >= TUNING.BELT_PROGRESS_MAX) continue
      const progress = item.location.progress
      const blocked = items.some((other) => other.id !== item.id && other.location.kind === 'onBelt' && other.location.progress > progress && other.location.progress - progress <= TUNING.BELT_MIN_SPACING)
      if (!blocked) item.location.progress++
    }
  }
}

function recordDelivery(state: SimState, pad: OutputPad, item: Item): void {
  if (item.type !== pad.itemType) return
  removeItem(state, item.id); pad.deliveryTicks.push(state.tick); pad.totalDelivered++
}

export function displayedRate(pad: OutputPad, tick: number): number {
  const count = pad.deliveryTicks.filter((deliveryTick) => deliveryTick > tick - TUNING.RATE_WINDOW).length
  return Math.trunc((count * TUNING.TICKS_PER_SECOND * 60) / TUNING.RATE_WINDOW)
}

function sinkPhase(state: SimState): void {
  const pads = state.buildings.filter((building): building is OutputPad => building.type === 'outputPad').sort((a, b) => a.id - b.id)
  for (const pad of pads) {
    pad.deliveryTicks = pad.deliveryTicks.filter((tick) => tick > state.tick - TUNING.RATE_WINDOW)
    const directlyDropped = state.items.filter((item) => item.location.kind === 'inBuffer' && item.location.buildingId === pad.id).sort((a, b) => a.id - b.id)
    for (const item of directlyDropped) recordDelivery(state, pad, item)
    const ready=connectedInputBelts(state,pad.pos)
      .flatMap((belt)=>beltItems(state,belt.pos))
      .filter((item)=>item.location.kind==='onBelt'&&item.location.progress>=TUNING.BELT_PROGRESS_MAX&&item.type===pad.itemType)
      .sort((a,b)=>a.id-b.id)[0]
    if(ready)recordDelivery(state,pad,ready)
    const rate = displayedRate(pad, state.tick); pad.bestRate = Math.max(pad.bestRate, rate)
  }
  const allMet = pads.length > 0 && pads.every((pad) => pad.countGoal ? pad.totalDelivered >= pad.countGoal : displayedRate(pad, state.tick) >= pad.goalPerMin)
  if (pads.some((pad) => pad.countGoal)) state.goal.achievedTicks = allMet ? TUNING.RATE_WINDOW : 0
  else state.goal.achievedTicks = allMet ? state.goal.achievedTicks + 1 : 0
  const aggregateRate = pads.reduce((sum, pad) => sum + displayedRate(pad, state.tick), 0)
  state.metrics.bestRate = Math.max(state.metrics.bestRate, aggregateRate)
  if (!state.goal.victory && state.goal.achievedTicks >= TUNING.RATE_WINDOW) {
    state.goal.victory = true; state.goal.victoryTick = state.tick; state.goal.steadyStateRate = aggregateRate
  }
}

/** Advance exactly one deterministic 100ms simulation tick. The input is never mutated. */
export function step(previous: SimState): SimState {
  const state = cloneState(previous)
  spawnPhase(state)
  machinePhase(state)
  armPhase(state)
  launcherPhase(state)
  airbornePhase(state)
  beltPhase(state)
  sinkPhase(state)
  state.tick++
  return state
}

export function runTicks(initial: SimState, ticks: number): SimState {
  let state = initial
  for (let index = 0; index < ticks; index++) state = step(state)
  return state
}
