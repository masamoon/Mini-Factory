export type Direction = 'N' | 'E' | 'S' | 'W'
export type ItemType = 'copperOre' | 'copperPlate' | 'circuit' | 'tinOre' | 'moltenCopper' | 'emptyMold' | 'castPart'
export type BuildingType = 'belt' | 'oreNode' | 'outputPad' | 'smelter' | 'assembler' | 'arm' | 'launcher' | 'catcher' | 'fan'
export type Verb = 'belt' | 'arm' | 'launcher' | 'catcher' | 'fan'

export interface Point { x: number; y: number }

export interface OnBeltLocation { kind: 'onBelt'; tileX: number; tileY: number; progress: number }
export interface InBufferLocation { kind: 'inBuffer'; buildingId: number; slotIndex: number; buffer: 'input' | 'output' }
export interface HeldLocation { kind: 'heldByArm'; armId: number }
export interface OnGroundLocation { kind: 'onGround'; tileX: number; tileY: number }
export interface AirborneLocation {
  kind: 'airborne'
  flight: {
    start: Point
    target: Point
    elapsed: number
    duration: number
    crossedFanIds: number[]
    lastTile: Point
  }
}
export type ItemLocation = OnBeltLocation | InBufferLocation | HeldLocation | AirborneLocation | OnGroundLocation

export interface Item {
  id: number
  type: ItemType
  mass: number
  location: ItemLocation
}

interface BuildingBase { id: number; type: BuildingType; pos: Point; facing: Direction; fixed: boolean }
export interface Belt extends BuildingBase { type: 'belt'; mergeCursor: number }
export interface OreNode extends BuildingBase { type: 'oreNode'; itemType: ItemType; cooldown: number; pattern?: ItemType[]; patternIndex: number }
export interface OutputPad extends BuildingBase {
  type: 'outputPad'
  itemType: ItemType
  goalPerMin: number
  countGoal?: number
  deliveryTicks: number[]
  totalDelivered: number
  bestRate: number
}
export interface Machine extends BuildingBase {
  type: 'smelter' | 'assembler'
  input: number[]
  output: number[]
  workTimer: number
  completedCycles: number
  starvedTicks: number
  blockedTicks: number
  recentCycleTicks: number[]
}
export interface ArmPair { source: Point; target: Point }
export interface Arm extends BuildingBase {
  type: 'arm'
  program: ArmPair[]
  programIndex: number
  phaseOffset: number
  heldItemId?: number
  activePair?: ArmPair
  stalled: boolean
  idleBeats: number
}
export interface Launcher extends BuildingBase {
  type: 'launcher'
  input: number[]
  landingTile: Point
  cooldown: number
}
export interface Catcher extends BuildingBase { type: 'catcher'; buffer: number[] }
export interface Fan extends BuildingBase { type: 'fan'; pulsePhase: number; periodTicks: number; activeTicks: number; pulseStrength: number }
export type Building = Belt | OreNode | OutputPad | Machine | Arm | Launcher | Catcher | Fan

export interface TerrainTile { type: 'rock' | 'chasm' | 'ice'; pos: Point }
export interface GoalStatus { achievedTicks: number; victory: boolean; victoryTick?: number; steadyStateRate: number }
export interface Metrics { leaks: number; armStalls: number; tilesUsed: number; buildingsUsed: number; bestRate: number }
export interface SimState {
  version: 1
  levelId: string
  tick: number
  width: number
  height: number
  terrain: TerrainTile[]
  buildings: Building[]
  items: Item[]
  nextEntityId: number
  goal: GoalStatus
  metrics: Metrics
}

export interface TerrainDescriptor { type: 'rock' | 'chasm' | 'ice'; tiles: [number, number][] }
export interface FixedDescriptor {
  type: 'oreNode' | 'outputPad' | 'smelter' | 'assembler' | 'fan'
  pos: [number, number]
  facing?: Direction
  item?: ItemType
  goalPerMin?: number
  countGoal?: number
  pulsePhase?: number
  periodTicks?: number
  activeTicks?: number
}
export interface LevelDefinition {
  id: string
  name: string
  chapter: number
  teaches: string
  grid: { w: number; h: number }
  terrain: TerrainDescriptor[]
  fixed: FixedDescriptor[]
  allowedVerbs: Verb[]
  unlocksOnVictory?: Verb[]
  histogramMetrics: ('tiles' | 'buildings' | 'rate' | 'idleBeats')[]
  prebuilt?: SolutionDescriptor
}

export interface PlacementDescriptor {
  type: Verb | 'smelter' | 'assembler'
  pos: [number, number]
  facing?: Direction
  landingTile?: [number, number]
  program?: Array<[[number, number], [number, number]]>
  phaseOffset?: number
}
export interface SolutionDescriptor { v: 1; levelId: string; placements: PlacementDescriptor[] }
