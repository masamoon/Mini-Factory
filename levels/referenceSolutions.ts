import type { Direction, PlacementDescriptor, Point, SolutionDescriptor } from '../sim'

type Tuple = [number, number]

function direction(from: Tuple, to: Tuple): Direction {
  if (to[0] > from[0]) return 'E'
  if (to[0] < from[0]) return 'W'
  if (to[1] > from[1]) return 'S'
  return 'N'
}

/** Expands an orthogonal polyline into one descriptor per belt tile. */
export function beltLine(points: Tuple[], finalFacing?: Direction): PlacementDescriptor[] {
  const expanded: Tuple[] = []
  for (let segment = 0; segment < points.length - 1; segment++) {
    const from = points[segment]!; const to = points[segment + 1]!
    const dx = Math.sign(to[0] - from[0]); const dy = Math.sign(to[1] - from[1])
    let x = from[0]; let y = from[1]
    if (!expanded.some(([px, py]) => px === x && py === y)) expanded.push([x, y])
    while (x !== to[0] || y !== to[1]) { x += dx; y += dy; if (!expanded.some(([px, py]) => px === x && py === y)) expanded.push([x, y]) }
  }
  return expanded.map((pos, index) => ({ type: 'belt', pos, facing: expanded[index + 1] ? direction(pos, expanded[index + 1]!) : finalFacing ?? 'E' }))
}

const solution = (levelId: string, placements: PlacementDescriptor[]): SolutionDescriptor => ({ v: 1, levelId, placements })

export const REFERENCE_SOLUTIONS: Record<string, SolutionDescriptor> = {
  '1.1': solution('1.1', beltLine([[1,3],[7,3]], 'E')),
  '1.2': solution('1.2', [
    ...beltLine([[1,3],[3,3],[3,2]], 'E'),
    ...beltLine([[5,2],[7,2]], 'E')
  ]),
  '1.3': solution('1.3', [
    ...beltLine([[1,2],[3,2],[3,4]], 'E'),
    ...beltLine([[1,6],[3,6],[3,5]], 'N'),
    { type: 'belt', pos: [4,4], facing: 'E' },
    ...beltLine([[6,4],[7,4]], 'E')
  ]),
  '1.4': solution('1.4', [
    ...beltLine([[1,3],[1,2],[3,2]], 'S'),
    ...beltLine([[3,4],[3,5],[6,5],[6,3],[9,3]], 'E'),
    ...beltLine([[1,7],[1,10],[8,10],[8,7],[9,7]], 'E')
  ]),
  '2.1': solution('2.1', [
    ...beltLine([[1,3],[2,3]], 'E'),
    { type: 'arm', pos: [3,3], program: [[[2,3],[5,3]]], phaseOffset: 0 },
    ...beltLine([[5,3],[7,3]], 'E')
  ]),
  '2.2': solution('2.2', [
    ...beltLine([[1,3],[1,2],[3,2]], 'S'),
    ...beltLine([[3,4],[3,5],[6,5],[6,3],[9,3]], 'E'),
    ...beltLine([[1,7],[1,10],[8,10],[8,7],[9,7]], 'E')
  ]),
  '2.3': solution('2.3', [
    ...beltLine([[1,4],[4,4]], 'E'),
    { type: 'arm', pos: [5,4], program: [[[4,4],[6,3]],[[4,4],[6,5]]] },
    ...beltLine([[7,3],[8,3],[8,4],[9,4]], 'E'),
    ...beltLine([[7,5],[8,5]], 'N')
  ]),
  '2.4': solution('2.4', [
    ...beltLine([[1,3],[6,3]], 'E'), ...beltLine([[8,3],[8,3]], 'E')
  ]),
  '3.1': solution('3.1', [
    ...beltLine([[1,3],[2,3]], 'E'),
    { type: 'launcher', pos: [3,3], facing: 'E', landingTile: [7,3] },
    ...beltLine([[7,3],[9,3]], 'E')
  ]),
  '3.2': solution('3.2', [
    ...beltLine([[1,3],[2,3]], 'E'),
    { type: 'launcher', pos: [3,3], facing: 'E', landingTile: [7,3] },
    { type: 'catcher', pos: [7,3], facing: 'E' },
    ...beltLine([[8,3],[9,3]], 'E')
  ]),
  '3.3': solution('3.3', [
    ...beltLine([[1,2],[10,2]], 'E'),
    ...beltLine([[1,6],[3,6]], 'E'),
    { type: 'belt', pos: [5,6], facing: 'E' },
    { type: 'launcher', pos: [6,6], facing: 'E', landingTile: [8,6] },
    { type: 'catcher', pos: [8,6], facing: 'E' },
    ...beltLine([[9,6],[10,6]], 'E')
  ]),
  '3.4': solution('3.4', [
    ...beltLine([[1,4],[2,4]], 'E'),
    ...beltLine([[4,4],[4,5],[5,5]], 'N'),
    { type: 'arm', pos: [2,5], program: [[[2,4],[3,6]]], phaseOffset: 1 },
    { type: 'belt', pos: [4,6], facing: 'E' },
    { type: 'belt', pos: [5,6], facing: 'N' },
    { type: 'belt', pos: [5,3], facing: 'N' },
    { type: 'launcher', pos: [5,2], facing: 'N', landingTile: [10,3] },
    { type: 'catcher', pos: [10,3], facing: 'E' },
    { type: 'belt', pos: [11,3], facing: 'E' }
  ])
}

export type CrosswindsSchool = 'ground' | 'timing' | 'aim-off' | 'unclassified'

export function classifyCrosswinds(descriptor: SolutionDescriptor): CrosswindsSchool {
  if (descriptor.levelId !== '3.4') return 'unclassified'
  const usesStrip = descriptor.placements.some((placement) => placement.pos[0] >= 6 && placement.pos[0] <= 7 && placement.pos[1] === 3 && placement.type !== 'launcher')
  if (usesStrip || descriptor.placements.filter((placement) => placement.type === 'arm').length >= 2) return 'ground'
  const launchers = descriptor.placements.filter((placement) => placement.type === 'launcher')
  const gatesLaunch = descriptor.placements.some((placement) => placement.type === 'arm' && placement.program?.some((pair) => launchers.some((launcher) => pair[1][0] === launcher.pos[0] && pair[1][1] === launcher.pos[1])))
  if (gatesLaunch) return 'timing'
  if (launchers.some((launcher) => launcher.landingTile && launcher.landingTile[1] > 3)) return 'aim-off'
  return 'unclassified'
}

export function placementPoint(placement: PlacementDescriptor): Point { return { x: placement.pos[0], y: placement.pos[1] } }
