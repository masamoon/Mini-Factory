import type { Point } from '../sim'

function samePoint(a: Point, b: Point): boolean { return a.x === b.x && a.y === b.y }

function appendStep(path: Point[], step: Point): void {
  const last = path.at(-1)
  if (last && samePoint(last, step)) return

  // Dragging back over the path behaves like a rubber band instead of leaving
  // duplicate tiles and contradictory belt directions behind.
  const existingIndex = path.findIndex((point) => samePoint(point, step))
  if (existingIndex >= 0) {
    path.splice(existingIndex + 1)
    return
  }
  path.push(step)
}

/** Extend a snapped path orthogonally, filling tiles skipped by fast pointer events. */
export function extendGridPath(current: Point[], target: Point): Point[] {
  if (!current.length) return [{ ...target }]
  const path = current.map((point) => ({ ...point }))
  const last = path.at(-1)!
  if (samePoint(last, target)) return path

  let cursor = { ...last }
  const previous = path.at(-2)
  const continuingHorizontal = previous ? previous.y === cursor.y : Math.abs(target.x - cursor.x) >= Math.abs(target.y - cursor.y)

  const moveX = (): void => {
    while (cursor.x !== target.x) {
      cursor = { x: cursor.x + Math.sign(target.x - cursor.x), y: cursor.y }
      appendStep(path, cursor)
    }
  }
  const moveY = (): void => {
    while (cursor.y !== target.y) {
      cursor = { x: cursor.x, y: cursor.y + Math.sign(target.y - cursor.y) }
      appendStep(path, cursor)
    }
  }

  // Preserve the current heading through a sparse/diagonal event, which makes
  // corner placement stable even when a finger crosses both axes at once.
  if (continuingHorizontal) { moveX(); moveY() } else { moveY(); moveX() }
  return path
}

export function isStationaryLongPress(durationMs: number, pointerTravelled: boolean, tileCount: number): boolean {
  return durationMs >= 550 && !pointerTravelled && tileCount === 1
}

/** Direction in which material leaves a conveyor cell, including its terminal cell. */
export function pathDirection(path:Point[],index:number):Point{
  const current=path[index];if(!current)return{x:1,y:0}
  const next=path[index+1];if(next)return{x:Math.sign(next.x-current.x),y:Math.sign(next.y-current.y)}
  const previous=path[index-1];return previous?{x:Math.sign(current.x-previous.x),y:Math.sign(current.y-previous.y)}:{x:1,y:0}
}
