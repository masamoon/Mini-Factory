import type { Profile } from '../meta/storage'
import type { LevelDefinition } from '../sim'

export function renderNetworkMap(host: HTMLElement, levels: LevelDefinition[], profile: Profile, open: (id: string) => void): void {
  const chapters = [...new Set(levels.map((level) => level.chapter))]
  host.innerHTML = `<main class="network-screen"><header class="network-header"><div><span class="eyebrow">Clockwork network</span><h1>Mini Factory</h1></div><div class="inventory">${Object.entries(profile.inventory).map(([item,count])=>`<span>${count} ${item}</span>`).join('') || '<span>Quiet for now</span>'}</div></header><div class="train-map">${chapters.map((chapter)=>{
    const chapterLevels=levels.filter((level)=>level.chapter===chapter); const unlocked=chapter<=profile.unlockedChapter
    return `<section class="chapter-line ${unlocked?'':'locked'}"><div class="chapter-title"><span>Chapter ${chapter}</span><strong>${chapter===1?'Belts':chapter===2?'Swing arms':'Launchers'}</strong></div><div class="station-line">${chapterLevels.map((level,index)=>{const solved=Boolean(profile.solved[level.id]);return `<button class="station ${solved?'solved':''}" data-level="${level.id}" ${unlocked?'':'disabled'}><i></i><span>${level.id}</span><strong>${level.name}</strong>${index===chapterLevels.length-1?'<em>capstone</em>':''}</button>`}).join('')}</div></section>`
  }).join('')}</div><p class="map-note">Solved dioramas keep producing while you’re away. Rebuild any station whenever you like.</p></main>`
  host.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((button)=>button.addEventListener('click',()=>open(button.dataset.level!)))
}
