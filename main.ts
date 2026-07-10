import './ui/styles.css'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { BoardRenderer, type BoardGesture } from './render/BoardRenderer'
import { LEVELS, getLevel } from './levels'
import { classifyCrosswinds } from './levels/referenceSolutions'
import { SoundManager } from './audio/sound'
import { createInitialState, displayedRate, step, TUNING, type Direction, type ItemType, type LevelDefinition, type PlacementDescriptor, type Point, type SimState, type SolutionDescriptor, type Verb } from './sim'
import { accrueOffline, createDebouncedSave, loadLevelSave, loadProfile, recordVictory, saveLevel, saveProfile, type Profile } from './meta/storage'
import { logEvent } from './meta/analytics'
import { renderNetworkMap } from './ui/networkMap'
import { showScorePanel } from './ui/scorePanel'

const ICONS: Record<Verb,string>={belt:'➜',arm:'⌁',launcher:'↗',catcher:'◉',fan:'✣'}
const SIMULATION_SPEEDS = [1, 2, 4, 8, 16] as const
type SimulationSpeed = typeof SIMULATION_SPEEDS[number]
const ITEM_LABELS:Record<ItemType,string>={copperOre:'Copper ore',copperPlate:'Copper plate',circuit:'Circuit',tinOre:'Tin ore',moltenCopper:'Molten copper',emptyMold:'Empty mold',castPart:'Cast part'}

class MiniFactoryApp {
  private profile: Profile = loadProfile()
  private level!: LevelDefinition
  private descriptor!: SolutionDescriptor
  private state!: SimState
  private previousState!: SimState
  private paused = true
  private simulationSpeed: SimulationSpeed = 1
  private selectedTool: Verb = 'belt'
  private undoStack: SolutionDescriptor[] = []
  private renderer?: BoardRenderer
  private sound = new SoundManager()
  private simulationFrame?: number
  private lastSimulationFrameAt?: number
  private simulationAccumulator = 0
  private scoreShown = false
  private programming?: { placementIndex: number; source?: Point }
  private longPressIndex?: number
  private restartConfirmTimer?: number
  private saveSoon = createDebouncedSave(() => this.persist())

  constructor(private root: HTMLElement) {
    const offline=accrueOffline(this.profile)
    if(offline.total>0){const note=document.createElement('div');note.className='offline-note';note.textContent=`Your network produced ${offline.total} items`;document.body.append(note);setTimeout(()=>note.remove(),4200)}
    this.openLevel('1.1')
    document.addEventListener('visibilitychange',()=>{if(document.hidden){this.persist();this.stopSimulation()}else this.syncSimulationLoop()})
    window.addEventListener('beforeunload',()=>this.persist())
  }

  private openLevel = async (id: string): Promise<void> => {
    this.stopSimulation()
    this.level=getLevel(id); const saved=loadLevelSave(id)
    this.descriptor=saved?.descriptor ?? this.authoredDescriptor()
    this.state=saved?.state?.levelId===id?saved.state:createInitialState(this.level,this.descriptor)
    this.previousState=this.state; this.paused=saved?.paused ?? true; this.simulationSpeed=this.validSimulationSpeed(saved?.simulationSpeed)??this.simulationSpeed; this.selectedTool=saved?.selectedTool ?? 'belt';this.scoreShown=this.state.goal.victory
    this.renderGameShell(); this.renderer=new BoardRenderer(this.root.querySelector('.board-host')!,this.handleGesture);await this.renderer.init();this.renderer.render(this.state)
    this.syncSimulationLoop()
    if(id==='1.1'&&!this.profile.gestureGhostSeen){const ghost=document.createElement('div');ghost.className='gesture-ghost';this.root.querySelector('.board-host')?.append(ghost);setTimeout(()=>ghost.remove(),3800);this.profile.gestureGhostSeen=true;saveProfile(this.profile)}
  }

  private renderGameShell(): void {
    this.root.innerHTML=`<main class="game-shell"><header class="top-bar"><button class="icon-button" data-map aria-label="Network map">⌂</button><div class="level-title"><span>Level ${this.level.id}</span><strong>${this.level.name}</strong></div><button class="icon-button" data-camera aria-label="Showcase mode">◉</button><div class="rate-pill"><i class="rate-fill"></i><div class="rate-copy"></div><span class="leaks"></span></div></header><section class="board-host"><div class="toast"></div><div class="radial" hidden><button data-delete>Delete</button><button data-rotate>Rotate</button><button data-inspect>Inspect</button></div></section><footer class="bottom-bar"><div class="palette">${this.level.allowedVerbs.map((verb,index)=>`<button class="tool-button ${verb===this.selectedTool?'selected':''}" data-tool="${verb}"><b>${ICONS[verb]}</b><span>${verb}</span>${index===this.level.allowedVerbs.length-1&&verb!=='belt'?'<i class="badge"></i>':''}</button>`).join('')}</div><div class="controls"><button class="undo-button restart-button" data-restart aria-label="Restart map" title="Restart map">↻</button><button class="undo-button" data-undo aria-label="Undo">↶</button><button class="undo-button speed-button" data-speed aria-label="Simulation speed ${this.simulationSpeed}×" title="Simulation speed">${this.simulationSpeed}×</button><button class="play-button" data-play aria-label="${this.paused?'Play':'Pause'}">${this.paused?'▶':'Ⅱ'}</button></div></footer></main><div class="score-layer"></div>`
    this.root.querySelector('[data-map]')?.addEventListener('click',()=>this.showMap())
    this.root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((button)=>button.addEventListener('click',()=>{this.selectedTool=button.dataset.tool as Verb;this.root.querySelectorAll('.tool-button').forEach((node)=>node.classList.toggle('selected',node===button));this.persist()}))
    this.root.querySelector('[data-play]')?.addEventListener('click',()=>this.togglePlay())
    this.root.querySelector('[data-speed]')?.addEventListener('click',()=>this.cycleSimulationSpeed())
    this.root.querySelector('[data-restart]')?.addEventListener('click',()=>this.requestRestart())
    this.root.querySelector('[data-undo]')?.addEventListener('click',()=>this.undo())
    this.root.querySelector('[data-delete]')?.addEventListener('click',()=>this.radialAction('delete'))
    this.root.querySelector('[data-rotate]')?.addEventListener('click',()=>this.radialAction('rotate'))
    this.root.querySelector('[data-inspect]')?.addEventListener('click',()=>this.radialAction('inspect'))
    let showcase=false;this.root.querySelector('[data-camera]')?.addEventListener('click',()=>{if(!this.state.goal.victory){this.toast('Solve this board to unlock showcase');return}showcase=!showcase;this.root.querySelector('.game-shell')?.classList.toggle('showcase',showcase);if(!showcase)this.toast('Use your screen recorder to share this factory')})
    this.updateHud()
  }

  private advanceSimulation = (): void => {
    if(this.paused||document.hidden||!this.renderer)return
    this.previousState=this.state
    const leaks=this.state.metrics.leaks,stalls=this.state.metrics.armStalls
    this.state=step(this.state)
    if(this.state.buildings.some((building)=>building.type==='arm'))this.sound.beat(Math.floor(this.state.tick/TUNING.BEAT_TICKS))
    if(this.state.metrics.leaks>leaks)this.sound.event('leak')
    if(this.state.metrics.armStalls>stalls)this.sound.event('stall')
    if(this.state.goal.victory&&!this.scoreShown)this.onVictory()
  }

  private simulationLoop = (now:number):void => {
    if(this.paused||document.hidden||!this.renderer)return
    const tickMs=1000/(TUNING.TICKS_PER_SECOND*this.simulationSpeed)
    if(this.lastSimulationFrameAt===undefined)this.lastSimulationFrameAt=now
    // Avoid replaying a large wall-clock gap after the browser or OS stalls.
    // The simulation remains fixed-step; only a short gap is caught up.
    this.simulationAccumulator+=Math.min(now-this.lastSimulationFrameAt,250)
    this.lastSimulationFrameAt=now
    let advanced=false
    while(this.simulationAccumulator>=tickMs){this.advanceSimulation();this.simulationAccumulator-=tickMs;advanced=true}
    if(advanced)this.updateHud()
    this.renderer.render(this.state,this.previousState,this.simulationAccumulator/tickMs)
    this.simulationFrame=window.requestAnimationFrame(this.simulationLoop)
  }

  private syncSimulationLoop():void{
    this.stopSimulation()
    if(!this.paused&&!document.hidden)this.simulationFrame=window.requestAnimationFrame(this.simulationLoop)
  }

  private stopSimulation():void{
    if(this.simulationFrame!==undefined){window.cancelAnimationFrame(this.simulationFrame);this.simulationFrame=undefined}
    this.lastSimulationFrameAt=undefined
    this.simulationAccumulator=0
  }

  private updateHud(): void {
    const pads=this.state.buildings.filter((building)=>building.type==='outputPad')
    const countGoal=pads.some((pad)=>pad.countGoal!==undefined)
    const rows=pads.map((pad)=>{
      const current=pad.countGoal===undefined?displayedRate(pad,this.state.tick):pad.totalDelivered
      const goal=pad.countGoal??pad.goalPerMin
      const met=current>=goal
      return `<div class="goal-row ${met?'met':''}"><span class="goal-item"><i class="item-swatch ${pad.itemType}"></i>${ITEM_LABELS[pad.itemType]}</span><strong>${current} / ${goal}${pad.countGoal===undefined?'/min':''}</strong></div>`
    }).join('')
    const holdSeconds=Math.ceil(TUNING.RATE_WINDOW/TUNING.TICKS_PER_SECOND)
    const remainingSeconds=Math.max(0,Math.ceil((TUNING.RATE_WINDOW-this.state.goal.achievedTicks)/TUNING.TICKS_PER_SECOND))
    const deliveriesRemaining=pads.reduce((sum,pad)=>sum+Math.max(0,(pad.countGoal??0)-pad.totalDelivered),0)
    const status=this.state.goal.victory?'Stable output achieved':countGoal?`${deliveriesRemaining} ${deliveriesRemaining===1?'delivery':'deliveries'} remaining`:this.state.goal.achievedTicks>0?`Hold steady · ${remainingSeconds}s left`:`All targets · hold ${holdSeconds}s`
    const outputSummary=pads.map((pad)=>`${ITEM_LABELS[pad.itemType]} ${pad.countGoal===undefined?displayedRate(pad,this.state.tick):pad.totalDelivered} of ${pad.countGoal??pad.goalPerMin}${pad.countGoal===undefined?' per minute':' delivered'}`).join(', ')
    const copy=this.root.querySelector<HTMLElement>('.rate-copy')
    if(copy){copy.innerHTML=`<div class="goal-rows">${rows}</div><span class="goal-status">${status}</span>`;copy.parentElement?.setAttribute('aria-label',`${outputSummary}. ${status}`)}
    const progress=countGoal?Math.min(...pads.map((pad)=>pad.totalDelivered/Math.max(1,pad.countGoal??1))):this.state.goal.victory?1:this.state.goal.achievedTicks/TUNING.RATE_WINDOW
    const fill=this.root.querySelector<HTMLElement>('.rate-fill');if(fill)fill.style.width=`${Math.min(100,progress*100)}%`
    this.root.querySelector('.rate-pill')?.classList.toggle('holding',!countGoal&&this.state.goal.achievedTicks>0&&!this.state.goal.victory)
    const leaks=this.root.querySelector('.leaks');if(leaks)leaks.textContent=this.state.metrics.leaks?`${this.state.metrics.leaks} leaked`:''
  }

  private togglePlay(): void {this.paused=!this.paused;const button=this.root.querySelector<HTMLButtonElement>('[data-play]');if(button){button.textContent=this.paused?'▶':'Ⅱ';button.ariaLabel=this.paused?'Play':'Pause'}this.syncSimulationLoop();if(this.paused)this.renderer?.render(this.state);this.persist()}
  private validSimulationSpeed(value:unknown):SimulationSpeed|undefined{return SIMULATION_SPEEDS.find((speed)=>speed===value)}
  private cycleSimulationSpeed():void{
    const index=SIMULATION_SPEEDS.indexOf(this.simulationSpeed)
    this.simulationSpeed=SIMULATION_SPEEDS[(index+1)%SIMULATION_SPEEDS.length]!
    const button=this.root.querySelector<HTMLButtonElement>('[data-speed]')
    if(button){button.textContent=`${this.simulationSpeed}×`;button.ariaLabel=`Simulation speed ${this.simulationSpeed}×`}
    this.persist()
  }
  private authoredDescriptor():SolutionDescriptor{return this.level.prebuilt?structuredClone(this.level.prebuilt):{v:1,levelId:this.level.id,placements:[]}}
  private cloneDescriptor():SolutionDescriptor{return JSON.parse(JSON.stringify(this.descriptor)) as SolutionDescriptor}
  private checkpoint():void{this.undoStack.push(this.cloneDescriptor());if(this.undoStack.length>50)this.undoStack.shift()}
  private applyEdit():void{try{this.state=createInitialState(this.level,this.descriptor);this.previousState=this.state;this.sound.event('place');void Haptics.impact({style:ImpactStyle.Light}).catch(()=>{});this.saveSoon();this.updateHud();this.renderer?.render(this.state)}catch(error){this.descriptor=this.undoStack.pop()??this.descriptor;this.toast(error instanceof Error?error.message:'That placement does not fit')}}

  private handleGesture = (gesture: BoardGesture): void => {
    if(!this.paused){this.toast('Pause to edit');return}
    const first=gesture.tiles[0]!;const existingIndex=this.descriptor.placements.findIndex((placement)=>placement.pos[0]===first.x&&placement.pos[1]===first.y)
    if(gesture.longPress){if(existingIndex>=0){this.longPressIndex=existingIndex;this.root.querySelector<HTMLElement>('.radial')!.hidden=false}else if(gesture.startBuilding)this.toast(this.inspectBuilding(gesture.startBuilding));return}
    if(this.programming){this.programArm(first);return}
    if(gesture.startBuilding?.type==='arm'){this.programming={placementIndex:existingIndex};this.toast('Tap a source tile');return}
    if(gesture.startBuilding?.type==='launcher'&&existingIndex>=0&&gesture.tiles.length>1){this.checkpoint();this.descriptor.placements[existingIndex]!.landingTile=[gesture.tiles.at(-1)!.x,gesture.tiles.at(-1)!.y];this.applyEdit();return}
    if(this.selectedTool==='belt'){this.placeBelts(gesture.tiles);return}
    if(existingIndex>=0||gesture.startBuilding){this.toast('That tile is occupied');return}
    this.checkpoint();const placement:PlacementDescriptor={type:this.selectedTool,pos:[first.x,first.y],facing:'E'};if(this.selectedTool==='launcher')placement.landingTile=[first.x,first.y];this.descriptor.placements.push(placement);this.applyEdit()
  }

  private placeBelts(tiles:Point[]):void{
    this.checkpoint()
    let changed=0

    for(let index=0;index<tiles.length;index++){
      const tile=tiles[index]!
      const next=tiles[index+1]
      const previous=tiles[index-1]
      const terrain=this.state.terrain.find((entry)=>entry.pos.x===tile.x&&entry.pos.y===tile.y)

      // A drag stops at impassable terrain instead of invalidating every belt
      // that came before it. This makes the preview and committed path agree.
      if(terrain?.type==='rock'||terrain?.type==='chasm'){
        if(index===0)continue
        break
      }

      const toward=next??tile
      const from=next?tile:(previous??tile)
      const facing:Direction=toward.x>from.x?'E':toward.x<from.x?'W':toward.y>from.y?'S':toward.y<from.y?'N':'E'
      const placementIndex=this.descriptor.placements.findIndex((placement)=>placement.pos[0]===tile.x&&placement.pos[1]===tile.y)
      const placement=placementIndex>=0?this.descriptor.placements[placementIndex]:undefined
      const fixedBuilding=this.state.buildings.find((building)=>building.fixed&&building.pos.x===tile.x&&building.pos.y===tile.y)

      // Fixed elements and non-belt buildings act as connection points along a
      // continuous drag. Existing belts, however, must follow the new path.
      if(fixedBuilding||placement&&placement.type!=='belt')continue
      if(placement?.type==='belt'){
        if(placement.facing!==facing){placement.facing=facing;changed++}
        continue
      }

      this.descriptor.placements.push({type:'belt',pos:[tile.x,tile.y],facing})
      changed++
    }

    if(!changed){this.undoStack.pop();this.toast('Drag across empty floor');return}
    this.applyEdit()
  }

  private programArm(tile:Point):void{
    const mode=this.programming!;if(!mode.source){mode.source=tile;this.toast('Now tap the target');return}
    const arm=this.descriptor.placements[mode.placementIndex];if(!arm||arm.type!=='arm'){this.programming=undefined;return}
    this.checkpoint();arm.program??=[];arm.program.push([[mode.source.x,mode.source.y],[tile.x,tile.y]]);this.programming=undefined;this.applyEdit()
  }

  private radialAction(action:'delete'|'rotate'|'inspect'):void{
    const menu=this.root.querySelector<HTMLElement>('.radial');if(menu)menu.hidden=true;const index=this.longPressIndex;if(index===undefined)return;const placement=this.descriptor.placements[index];if(!placement)return
    if(action==='inspect'){this.toast(`${placement.type} · ${placement.facing??'E'}${placement.program?` · ${placement.program.length} pairs`:''}`);return}
    this.checkpoint();if(action==='delete')this.descriptor.placements.splice(index,1);else{const directions:Direction[]=['N','E','S','W'];placement.facing=directions[(directions.indexOf(placement.facing??'E')+1)%4]}this.applyEdit()
  }

  private inspectBuilding(building: SimState['buildings'][number]):string{if(building.type==='smelter'||building.type==='assembler')return `${building.type}: ${building.input.length} in · ${building.output.length} out`;if(building.type==='outputPad')return building.countGoal===undefined?`${ITEM_LABELS[building.itemType]} output: ${displayedRate(building,this.state.tick)} / ${building.goalPerMin} per minute · hold every target for ${TUNING.RATE_WINDOW/TUNING.TICKS_PER_SECOND}s`:`${ITEM_LABELS[building.itemType]} output: ${building.totalDelivered} / ${building.countGoal} delivered`;return building.type}
  private undo():void{const previous=this.undoStack.pop();if(!previous){this.toast('Nothing to undo');return}this.descriptor=previous;this.applyEdit()}
  private requestRestart():void{
    const button=this.root.querySelector<HTMLButtonElement>('[data-restart]')
    if(!button)return
    if(button.dataset.confirm!=='true'){
      button.dataset.confirm='true';button.classList.add('confirming');button.textContent='?';button.ariaLabel='Confirm restart'
      this.toast('Tap restart again to clear this map')
      window.clearTimeout(this.restartConfirmTimer)
      this.restartConfirmTimer=window.setTimeout(()=>this.clearRestartConfirmation(),8000)
      return
    }

    this.clearRestartConfirmation()
    this.checkpoint()
    this.stopSimulation()
    this.descriptor=this.authoredDescriptor()
    this.state=createInitialState(this.level,this.descriptor)
    this.previousState=this.state
    this.paused=true;this.scoreShown=false;this.programming=undefined;this.longPressIndex=undefined
    const play=this.root.querySelector<HTMLButtonElement>('[data-play]');if(play){play.textContent='▶';play.ariaLabel='Play'}
    const radial=this.root.querySelector<HTMLElement>('.radial');if(radial)radial.hidden=true
    const scoreLayer=this.root.querySelector<HTMLElement>('.score-layer');if(scoreLayer){scoreLayer.classList.remove('visible');scoreLayer.innerHTML=''}
    this.updateHud();this.renderer?.render(this.state);this.persist();this.toast('Map restarted')
  }
  private clearRestartConfirmation():void{
    if(this.restartConfirmTimer!==undefined){window.clearTimeout(this.restartConfirmTimer);this.restartConfirmTimer=undefined}
    const button=this.root.querySelector<HTMLButtonElement>('[data-restart]')
    if(button){delete button.dataset.confirm;button.classList.remove('confirming');button.textContent='↻';button.ariaLabel='Restart map'}
  }
  private toast(message:string):void{const toast=this.root.querySelector<HTMLElement>('.toast');if(!toast)return;toast.textContent=message;toast.classList.add('visible');window.setTimeout(()=>toast.classList.remove('visible'),1800)}
  private persist():void{if(!this.level||!this.state)return;saveLevel(this.level.id,{descriptor:this.descriptor,state:this.state,paused:this.paused,simulationSpeed:this.simulationSpeed,selectedTool:this.selectedTool,savedAt:Date.now()})}

  private onVictory():void{
    const first=!this.profile.solved[this.level.id];this.scoreShown=true;recordVictory(this.profile,this.level.id,this.state);this.sound.event('victory');void Haptics.impact({style:ImpactStyle.Medium}).catch(()=>{});logEvent('level_victory',this.level.id);if(this.level.id==='3.4')logEvent('solution_school',this.level.id,classifyCrosswinds(this.descriptor));const layer=this.root.querySelector<HTMLElement>('.score-layer');if(layer)showScorePanel(layer,this.state,first,()=>{});this.persist()
  }

  private showMap():void{this.clearRestartConfirmation();this.persist();this.stopSimulation();this.renderer?.destroy();this.renderer=undefined;renderNetworkMap(this.root,LEVELS,this.profile,(id)=>void this.openLevel(id))}
}

const root=document.querySelector<HTMLElement>('#app')
if(!root)throw new Error('Missing app root')
new MiniFactoryApp(root)
