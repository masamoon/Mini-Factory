import type { Profile } from '../meta/storage'
import type { LevelDefinition } from '../sim'

const CHAPTER_NAMES:Record<number,string>={1:'Powertrain foundations',2:'Industrial machines',3:'Systems design',4:'Masterworks'}
const chapterName=(chapter:number):string=>CHAPTER_NAMES[chapter]??'Mechanical works'
export function renderNetworkMap(host:HTMLElement,levels:LevelDefinition[],profile:Profile,open:(id:string)=>void):void{
  const chapters=[...new Set(levels.map((level)=>level.chapter))]
  host.innerHTML=`<main class="network-screen"><header class="network-header"><div><span class="eyebrow">Mechanical works</span><h1>Mini Factory</h1></div><div class="inventory"><span>${Object.keys(profile.solved).length} contracts complete</span></div></header><div class="train-map">${chapters.map((chapter)=>{
    const entries=levels.filter((level)=>level.chapter===chapter),unlocked=chapter<=profile.unlockedChapter
    return `<section class="chapter-line ${unlocked?'':'locked'}"><div class="chapter-title"><span>Chapter ${chapter}</span><strong>${chapterName(chapter)}</strong></div><div class="station-line">${entries.map((level,index)=>`<button class="station ${profile.solved[level.id]?'solved':''}" data-level="${level.id}" ${unlocked?'':'disabled'}><i></i><span>${level.id}</span><strong>${level.name}</strong>${index===entries.length-1?'<em>capstone</em>':''}</button>`).join('')}</div></section>`
  }).join('')}</div><section class="workshop-card ${profile.workshopUnlocked?'':'locked'}"><div><span class="eyebrow">Free build</span><h2>Engine Workshop</h2><p>Build gearboxes, pumps, engines, and power units against measured loads.</p></div><button data-level="workshop" ${profile.workshopUnlocked?'':'disabled'}>${profile.workshopUnlocked?'Enter workshop':'Complete 2.4 to unlock'}</button></section></main>`
  host.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((button)=>button.addEventListener('click',()=>open(button.dataset.level!)))
}
