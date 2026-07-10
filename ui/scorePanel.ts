import { histogramFor } from '../meta/histograms'
import type { SimState } from '../sim'

function histogramRow(label: string, values: number[], player: number, lowerBetter: boolean): string {
  const max = Math.max(player, ...values, 1); const buckets = 12
  const counts = Array.from({ length: buckets }, () => 0)
  for (const value of values) counts[Math.min(buckets - 1, Math.floor((value / max) * (buckets - 1)))]!++
  const peak = Math.max(...counts, 1); const dot = Math.min(buckets - 1, Math.floor((player / max) * (buckets - 1)))
  return `<div class="hist-row"><div class="hist-label"><span>${label}</span><strong>${player}${lowerBetter ? '' : '/min'}</strong></div><div class="hist-bars" aria-label="${label} distribution">${counts.map((count,index)=>`<i style="height:${Math.max(8,(count/peak)*100)}%" class="${index===dot?'player-dot':''}"></i>`).join('')}</div></div>`
}

export function showScorePanel(host: HTMLElement, state: SimState, firstVictory: boolean, onClose: () => void): void {
  const seeds = histogramFor(state.levelId)
  host.innerHTML = `<section class="score-sheet" aria-label="Victory scores">
    <div class="score-kicker">${firstVictory ? 'Factory online' : 'Personal best updated'}</div>
    <h2>Your machine found its rhythm.</h2>
    ${histogramRow('Tiles used', seeds.tiles, state.metrics.tilesUsed, true)}
    ${histogramRow('Buildings', seeds.buildings, state.metrics.buildingsUsed, true)}
    ${histogramRow('Best rate', seeds.rate, state.metrics.bestRate, false)}
    <p class="score-note">The brass dot is you. The bars are first solutions from other builders.</p>
    <button class="primary-button" data-close-score>Keep watching</button>
  </section>`
  host.classList.add('visible'); host.querySelector<HTMLButtonElement>('[data-close-score]')?.addEventListener('click', () => { host.classList.remove('visible'); onClose() })
}
