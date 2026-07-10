export interface HistogramSeed { tiles: number[]; buildings: number[]; rate: number[] }

function spread(center: number, width: number, count = 40): number[] {
  return Array.from({ length: count }, (_, index) => Math.max(0, center + ((index * 17) % (width * 2 + 1)) - width)).sort((a, b) => a - b)
}

export function histogramFor(levelId: string): HistogramSeed {
  const chapter = Number(levelId.split('.')[0] ?? 1); const capstone = levelId.endsWith('.4')
  return {
    tiles: spread(capstone ? 22 - chapter * 2 : 10 + chapter, capstone ? 10 : 5),
    buildings: spread(2 + chapter, 2),
    rate: spread(capstone ? 19 : 24, 8)
  }
}
