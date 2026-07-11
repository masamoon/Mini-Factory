import type { SimState } from '../sim'

export function showScorePanel(host:HTMLElement,state:SimState,firstVictory:boolean,onClose:()=>void,onNext?:()=>void):void{
  const metrics=state.metrics
  host.innerHTML=`<section class="score-sheet" aria-label="Contract complete">
    <div class="score-kicker">${firstVictory?'Machine accepted':'Personal best updated'}</div>
    <h2>Your mechanism does the work.</h2>
    <div class="metric-grid"><div><span>Parts</span><strong>${metrics.partCount}</strong></div><div><span>Footprint</span><strong>${metrics.footprint}</strong></div><div><span>Time</span><strong>${(metrics.completionTicks/10).toFixed(1)}s</strong></div><div><span>Fuel</span><strong>${metrics.fuelConsumed}</strong></div><div><span>Jam time</span><strong>${(metrics.jamTicks/10).toFixed(1)}s</strong></div></div>
    <p class="score-note">The contract is the finish line. Compactness, speed, fuel, and smooth running are yours to improve.</p>
    <div class="score-actions ${onNext?'':'single'}"><button class="secondary-button" data-close-score>Keep watching</button>${onNext?'<button class="primary-button" data-next-contract>Next contract</button>':''}</div>
  </section>`
  host.classList.add('visible');host.querySelector<HTMLButtonElement>('[data-close-score]')?.addEventListener('click',()=>{host.classList.remove('visible');onClose()})
  host.querySelector<HTMLButtonElement>('[data-next-contract]')?.addEventListener('click',()=>{host.classList.remove('visible');onNext?.()})
}
