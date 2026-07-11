export type Direction = 'N' | 'E' | 'S' | 'W'
export interface Point { x: number; y: number }

export type PartType =
  | 'motor' | 'burner' | 'smallGear' | 'largeGear' | 'crank'
  | 'slider' | 'cam' | 'lever' | 'conveyor'
export type ConnectionType = 'shaft' | 'rod' | 'spring'
export type Tool = PartType | ConnectionType
export type ResourceType = 'fuelPellet' | 'blank' | 'stampedPart'
export type EnvironmentType =
  | 'itemSource' | 'outputBin' | 'weight' | 'pump' | 'pressDie'
  | 'rotarySensor' | 'linearSensor' | 'timingSensor' | 'anchor' | 'blocker'
export type EditorTool = 'select' | Tool | EnvironmentType
export type PinName = 'axle' | 'pin' | 'input' | 'output' | 'drive' | 'slide' | 'anchor'

export interface PinRef { partId: string; pin: PinName }

export interface PartDescriptor {
  id: string
  type: PartType
  pos: [number, number]
  facing?: Direction
  path?: [number, number][]
  mountedOn?: string
  phaseOffset?: number
}

export interface ConnectionDescriptor {
  id: string
  type: ConnectionType
  from: PinRef
  to: PinRef
  path?: [number, number][]
}

export interface EnvironmentDescriptor {
  id: string
  type: EnvironmentType
  pos: [number, number]
  facing?: Direction
  resource?: ResourceType
  periodTicks?: number
  load?: number
  pressure?: number
  /** Restrict a machine fixture or sensor to one authored moving part. */
  partId?: string
}

export type ContractClause =
  | { id: string; kind: 'rotate'; sensorId: string; turns: number; direction?: 1 | -1 }
  | { id: string; kind: 'lift'; sensorId: string; position: number; holdTicks: number }
  | { id: string; kind: 'liftCycles'; sensorId: string; count: number }
  | { id: string; kind: 'strokes'; sensorId: string; count: number }
  | { id: string; kind: 'pump'; pumpId: string; cycles: number; pressure: number; holdTicks?: number }
  | { id: string; kind: 'sequence'; sensorIds: string[]; cycles: number; toleranceTicks: number }
  | { id: string; kind: 'process'; count: number }
  | { id: string; kind: 'deliver'; binId: string; resource: ResourceType; count: number }
  | { id: string; kind: 'sustain'; sensorId: string; ticks: number }

export interface ContractDefinition { title: string; clauses: ContractClause[] }

export interface SolutionDescriptor {
  v: 2
  levelId: string
  parts: PartDescriptor[]
  connections: ConnectionDescriptor[]
  fixtures?: EnvironmentDescriptor[]
}

export interface LevelDefinition {
  id: string
  revision?: number
  name: string
  chapter: number
  teaches: string
  buildHint?: string
  grid: { w: number; h: number }
  terrain: Array<{ type: 'rock'; tiles: [number, number][] }>
  fixedParts: PartDescriptor[]
  environment: EnvironmentDescriptor[]
  allowedParts: Tool[]
  unlocksOnVictory?: Tool[]
  contract?: ContractDefinition
  workshop?: boolean
  prebuilt?: SolutionDescriptor
}

export type JamReason = 'overloaded' | 'ratio-conflict' | 'blocked' | 'collision' | 'unreachable-rod'

export interface PartState {
  id: string
  type: PartType
  pos: Point
  facing: Direction
  path: Point[]
  mountedOn?: string
  phaseOffset: number
  fixed: boolean
  powered: boolean
  direction: 1 | -1
  speed: number
  phase: number
  torqueAvailable: number
  torqueDemand: number
  jamReason?: JamReason
  linearPosition: number
  previousLinearPosition: number
  completedCycles: number
  fuelTicks: number
  buffer: string[]
}

export interface ConnectionState {
  id: string
  type: ConnectionType
  from: PinRef
  to: PinRef
  path: Point[]
  active: boolean
  jamReason?: JamReason
}

export type ResourceLocation =
  | { kind: 'onConveyor'; partId: string; pathIndex: number; progress: number }
  | { kind: 'buffer'; partId: string }
  | { kind: 'ground'; pos: Point }

export interface ResourceState { id: string; type: ResourceType; mass: number; location: ResourceLocation }

export interface EnvironmentState {
  id: string
  type: EnvironmentType
  pos: Point
  facing: Direction
  resource?: ResourceType
  periodTicks: number
  cooldown: number
  load: number
  pressure: number
  partId?: string
  value: number
  cycles: number
  delivered: Record<ResourceType, number>
  active: boolean
  lastTriggerTick?: number
}

export interface ClauseStatus { id: string; current: number; target: number; met: boolean; label: string }
export interface GoalStatus {
  victory: boolean
  victoryTick?: number
  clauses: ClauseStatus[]
  sequence: Array<{ sensorId: string; tick: number }>
  processed: number
}
export interface Metrics {
  partCount: number
  footprint: number
  completionTicks: number
  fuelConsumed: number
  jamTicks: number
}

export interface SimState {
  version: 2
  levelId: string
  levelRevision?: number
  tick: number
  width: number
  height: number
  terrain: Point[]
  parts: PartState[]
  connections: ConnectionState[]
  resources: ResourceState[]
  environment: EnvironmentState[]
  nextResourceId: number
  contract?: ContractDefinition
  goal: GoalStatus
  metrics: Metrics
}
