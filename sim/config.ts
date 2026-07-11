/** The single source of truth for deterministic mechanical tuning. */
export const TUNING = Object.freeze({
  TICKS_PER_SECOND: 10,
  ANGLE_UNITS: 720,
  MOTOR_SPEED: 24,
  MOTOR_TORQUE: 48,
  BURNER_SPEED: 20,
  BURNER_TORQUE: 64,
  FUEL_TICKS: 160,
  CONVEYOR_PROGRESS_MAX: 10,
  CONVEYOR_ITEM_SPACING: 4,
  CONVEYOR_MASS_TORQUE_DIVISOR: 2,
  RESOURCE_SPAWN_TICKS: 18,
  MAX_ROD_REACH: 6,
  AUTOSAVE_DEBOUNCE_MS: 500,
  OFFLINE_CAP_SECONDS: 8 * 60 * 60
} as const)

export type Tuning = typeof TUNING
