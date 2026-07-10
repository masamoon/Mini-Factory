import type { Direction, Point } from './types'

export const DIRECTION_VECTOR: Record<Direction, Point> = {
  N: { x: 0, y: -1 }, E: { x: 1, y: 0 }, S: { x: 0, y: 1 }, W: { x: -1, y: 0 }
}

export function add(point: Point, direction: Direction, distance = 1): Point {
  const vector = DIRECTION_VECTOR[direction]
  return { x: point.x + vector.x * distance, y: point.y + vector.y * distance }
}

export function samePoint(a: Point, b: Point): boolean { return a.x === b.x && a.y === b.y }
export function pointKey(point: Point): string { return `${point.x},${point.y}` }
export function chebyshev(a: Point, b: Point): number { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) }
export function manhattan(a: Point, b: Point): number { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) }

export function inArmReach(base: Point, target: Point): boolean {
  const dx = Math.abs(base.x - target.x)
  const dy = Math.abs(base.y - target.y)
  return (dx <= 1 && dy <= 1 && dx + dy > 0) || (dx === 2 && dy === 0) || (dy === 2 && dx === 0)
}

export function integerLerp(start: Point, end: Point, elapsed: number, duration: number): Point {
  if (duration <= 0 || elapsed >= duration) return { ...end }
  return {
    x: start.x + Math.trunc(((end.x - start.x) * elapsed) / duration),
    y: start.y + Math.trunc(((end.y - start.y) * elapsed) / duration)
  }
}
