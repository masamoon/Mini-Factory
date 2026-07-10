import { Application, Container, Graphics } from 'pixi.js'
import { TUNING } from '../config'
import { connectedInputBelts, connectedOutputBelt, directionFromTo, oppositeDirection } from '../sim/connectivity'
import { DIRECTION_VECTOR } from '../sim/geometry'
import type { Building, Item, ItemType, Point, SimState } from '../sim'
import { extendGridPath, isStationaryLongPress } from './gesturePath'

export interface BoardGesture { tiles: Point[]; startBuilding?: Building; longPress: boolean }

const COLORS = {
  board: 0xc7b991, grid: 0xa69976, rock: 0x5f625c, chasm: 0x49463f,
  brass: 0xb37a3d, steel: 0x69777b, belt: 0x555a54, dark: 0x25231f,
  ore: 0x493c33, plate: 0xf0bd55, circuit: 0x55bc78, accent: 0xdd704e,
  wind: 0x92c2ba, pad: 0x3f7567, paper: 0xf5edd8
}

export class BoardRenderer {
  readonly app = new Application()
  private root = new Container()
  private graphics = new Graphics()
  private tileSize = 32
  private offsetX = 0
  private offsetY = 0
  private state?: SimState
  private gestureTiles: Point[] = []
  private pointerDownAt = 0
  private pointerId?: number
  private pointerStart?: Point
  private pointerTravelled = false
  private resizeObserver?: ResizeObserver
  private renderFrame?: number
  private renderCount = 0
  private destroyed = false

  constructor(private readonly host: HTMLElement, private readonly onGesture: (gesture: BoardGesture) => void) {}

  async init(): Promise<void> {
    await this.app.init({ resizeTo: this.host, antialias: true, backgroundAlpha: 0, resolution: Math.min(2, devicePixelRatio) })
    this.host.appendChild(this.app.canvas)
    this.app.canvas.style.touchAction = 'none'
    this.app.canvas.style.userSelect = 'none'
    this.app.canvas.style.webkitUserSelect = 'none'
    this.root.addChild(this.graphics); this.app.stage.addChild(this.root)
    this.app.ticker.stop()
    this.app.canvas.setAttribute('aria-label', 'Factory board')
    this.app.canvas.addEventListener('pointerdown', this.pointerDown)
    this.app.canvas.addEventListener('pointermove', this.pointerMove)
    this.app.canvas.addEventListener('pointerup', this.pointerUp)
    this.app.canvas.addEventListener('pointercancel', this.pointerCancel)
    this.app.canvas.addEventListener('contextmenu', (event) => event.preventDefault())
    this.resizeObserver = new ResizeObserver(() => {
      if (this.destroyed) return
      this.app.resize()
      this.requestRender()
    })
    this.resizeObserver.observe(this.host)
  }

  private eventTile = (event: PointerEvent): Point | undefined => {
    if (!this.state) return undefined
    const rect = this.app.canvas.getBoundingClientRect()
    const boardX = ((event.clientX - rect.left) * (this.app.screen.width / rect.width) - this.offsetX) / this.tileSize
    const boardY = ((event.clientY - rect.top) * (this.app.screen.height / rect.height) - this.offsetY) / this.tileSize
    // A small edge magnet keeps a finger just outside the miniature frame on
    // the nearest tile without allowing arbitrary off-board gestures.
    if (boardX < -0.35 || boardY < -0.35 || boardX >= this.state.width + 0.35 || boardY >= this.state.height + 0.35) return undefined
    return {
      x: Math.max(0, Math.min(this.state.width - 1, Math.floor(boardX))),
      y: Math.max(0, Math.min(this.state.height - 1, Math.floor(boardY)))
    }
  }

  private pointerDown = (event: PointerEvent): void => {
    const tile = this.eventTile(event); if (!tile) return
    event.preventDefault()
    this.pointerId = event.pointerId; this.pointerDownAt = performance.now(); this.gestureTiles = [tile]
    this.pointerStart = { x: event.clientX, y: event.clientY }; this.pointerTravelled = false
    this.app.canvas.setPointerCapture(event.pointerId)
  }
  private pointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointerId) return
    event.preventDefault()
    const events = event.getCoalescedEvents?.() ?? [event]
    for (const sample of events.length ? events : [event]) this.appendPointerSample(sample)
    this.requestRender()
  }
  private pointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointerId || !this.gestureTiles.length || !this.state) return
    event.preventDefault()
    // Browsers are allowed to deliver a down/up pair with no intermediate move
    // events. Sampling release makes fast flicks include their actual endpoint.
    this.appendPointerSample(event)
    const first = this.gestureTiles[0]!
    const gesture = {
      tiles: this.gestureTiles.map((tile) => ({ ...tile })),
      startBuilding: this.state.buildings.find((building) => building.pos.x === first.x && building.pos.y === first.y),
      longPress: isStationaryLongPress(performance.now() - this.pointerDownAt, this.pointerTravelled, this.gestureTiles.length)
    }
    this.resetPointer()
    this.requestRender()
    this.onGesture(gesture)
  }
  private pointerCancel = (event: PointerEvent): void => { if (event.pointerId === this.pointerId) { this.resetPointer(); this.requestRender() } }

  private appendPointerSample(event: PointerEvent): void {
    if (this.pointerStart && Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y) >= 8) this.pointerTravelled = true
    const tile = this.eventTile(event)
    if (tile) this.gestureTiles = extendGridPath(this.gestureTiles, tile)
  }

  private resetPointer(): void {
    this.pointerId = undefined; this.pointerStart = undefined; this.pointerTravelled = false; this.gestureTiles = []
  }

  private requestRender(): void {
    if(this.destroyed||!this.state||this.renderFrame!==undefined)return
    this.renderFrame=window.requestAnimationFrame(()=>{this.renderFrame=undefined;if(this.state)this.render(this.state)})
  }

  destroy():void{
    this.destroyed=true
    this.resizeObserver?.disconnect()
    if(this.renderFrame!==undefined)window.cancelAnimationFrame(this.renderFrame)
    this.app.destroy(true)
  }

  private tileCenter(point: Point): Point { return { x: this.offsetX + (point.x + 0.5) * this.tileSize, y: this.offsetY + (point.y + 0.5) * this.tileSize } }
  private armHandPoint(arm: Extract<Building,{type:'arm'}>,tick:number):Point {
    const center=this.tileCenter(arm.pos)
    const pair=arm.activePair??arm.program[arm.programIndex]
    if(!pair)return center
    const phase=((tick+arm.phaseOffset)%TUNING.BEAT_TICKS+TUNING.BEAT_TICKS)%TUNING.BEAT_TICKS/TUNING.BEAT_TICKS
    if(phase<.5){
      const source=this.tileCenter(pair.source),mix=phase*2
      return{x:source.x+(center.x-source.x)*mix,y:source.y+(center.y-source.y)*mix}
    }
    const target=this.tileCenter(pair.target),mix=(phase-.5)*2
    return{x:center.x+(target.x-center.x)*mix,y:center.y+(target.y-center.y)*mix}
  }

  private snapshotItemPoint(item:Item,state:SimState,tick:number):Point|undefined {
    const location = item.location
    if (location.kind === 'onBelt') {
      const belt = state.buildings.find((building) => building.type === 'belt' && building.pos.x === location.tileX && building.pos.y === location.tileY)
      const vector = belt ? DIRECTION_VECTOR[belt.facing] : { x: 0, y: 0 }
      return this.tileCenter({ x: location.tileX + vector.x * ((location.progress - 4.5) / 10), y: location.tileY + vector.y * ((location.progress - 4.5) / 10) })
    }
    if (location.kind === 'onGround') return this.tileCenter({ x: location.tileX, y: location.tileY })
    if (location.kind === 'inBuffer') { const building = state.buildings.find((entry) => entry.id === location.buildingId); return building ? this.tileCenter(building.pos) : undefined }
    if (location.kind === 'heldByArm') { const arm = state.buildings.find((entry):entry is Extract<Building,{type:'arm'}> => entry.id === location.armId&&entry.type==='arm'); return arm ? this.armHandPoint(arm,tick) : undefined }
    const flight=location.flight,progress=Math.min(1,flight.elapsed/Math.max(1,flight.duration))
    return this.tileCenter({x:flight.start.x+(flight.target.x-flight.start.x)*progress,y:flight.start.y+(flight.target.y-flight.start.y)*progress})
  }

  private itemPoint(item:Item,state:SimState,previousState:SimState,alpha:number):Point|undefined {
    const current=this.snapshotItemPoint(item,state,state.tick)
    const previousItem=previousState.items.find((entry)=>entry.id===item.id)
    const previous=previousItem?this.snapshotItemPoint(previousItem,previousState,previousState.tick):undefined
    if(!current||!previous)return current
    return{x:previous.x+(current.x-previous.x)*alpha,y:previous.y+(current.y-previous.y)*alpha}
  }

  render(state:SimState,previousState:SimState=state,interpolation=1):void {
    if(this.destroyed)return
    if(this.renderFrame!==undefined){window.cancelAnimationFrame(this.renderFrame);this.renderFrame=undefined}
    this.state = state
    this.renderCount++
    this.app.canvas.dataset.renderCount=String(this.renderCount)
    const alpha=Math.max(0,Math.min(1,interpolation))
    const visualTick=previousState.tick+(state.tick-previousState.tick)*alpha
    this.app.canvas.dataset.rendererMode='interpolated'
    const belts = state.buildings.filter((building) => building.type === 'belt').sort((a,b)=>a.pos.y-b.pos.y||a.pos.x-b.pos.x)
    this.app.canvas.dataset.beltCount = String(belts.length)
    this.app.canvas.dataset.beltLayout = belts.map((belt)=>`${belt.pos.x},${belt.pos.y}:${belt.facing}`).join('|')
    this.app.canvas.setAttribute('aria-label', `Factory board, ${belts.length} belts placed`)
    this.tileSize = Math.max(18, Math.floor(Math.min(this.app.screen.width / state.width, this.app.screen.height / state.height) * 0.94))
    this.offsetX = Math.floor((this.app.screen.width - state.width * this.tileSize) / 2)
    this.offsetY = Math.floor((this.app.screen.height - state.height * this.tileSize) / 2)
    const g = this.graphics; g.clear()
    g.roundRect(this.offsetX - 5, this.offsetY - 5, state.width * this.tileSize + 10, state.height * this.tileSize + 10, 10).fill({ color: COLORS.board })
    for (let y = 0; y < state.height; y++) for (let x = 0; x < state.width; x++) {
      g.rect(this.offsetX + x * this.tileSize, this.offsetY + y * this.tileSize, this.tileSize, this.tileSize).stroke({ color: COLORS.grid, width: 1, alpha: 0.45 })
    }
    for (const terrain of state.terrain) {
      const p = this.tileCenter(terrain.pos); const s = this.tileSize
      if (terrain.type === 'rock') g.roundRect(p.x-s*.42,p.y-s*.42,s*.84,s*.84,s*.12).fill({ color: COLORS.rock })
      if (terrain.type === 'chasm') { g.rect(p.x-s*.48,p.y-s*.48,s*.96,s*.96).fill({ color: COLORS.chasm }); g.moveTo(p.x-s*.3,p.y).lineTo(p.x+s*.3,p.y).stroke({ color: COLORS.grid, width: 2, alpha: .5 }) }
    }
    for (const building of state.buildings) this.drawBuilding(g,building,visualTick)
    this.drawGesturePreview(g)
    for (const item of state.items) this.drawItem(g,item,state,previousState,alpha)
    this.drawMasterWheel(g,visualTick)
    this.app.renderer.render(this.app.stage)
  }

  private drawGesturePreview(g: Graphics): void {
    if (this.gestureTiles.length < 2) return
    const s = this.tileSize
    for (let index = 0; index < this.gestureTiles.length; index++) {
      const tile = this.gestureTiles[index]!
      const p = this.tileCenter(tile)
      g.roundRect(p.x-s*.42,p.y-s*.3,s*.84,s*.6,s*.1).fill({ color: COLORS.accent, alpha: .34 })
      const next = this.gestureTiles[index + 1]
      const previous = this.gestureTiles[index - 1]
      const toward = next ?? tile; const from = next ? tile : (previous ?? tile)
      const dx = Math.sign(toward.x - from.x); const dy = Math.sign(toward.y - from.y)
      g.moveTo(p.x-dx*s*.14,p.y-dy*s*.14).lineTo(p.x+dx*s*.2,p.y+dy*s*.2).stroke({ color: COLORS.paper, width: Math.max(2,s*.05), alpha: .9 })
    }
  }

  private drawPort(g:Graphics,center:Point,size:number,direction:Building['facing'],kind:'input'|'output'):void {
    const vector=DIRECTION_VECTOR[direction]
    const color=kind==='input'?COLORS.wind:COLORS.plate
    const edge={x:center.x+vector.x*size*.4,y:center.y+vector.y*size*.4}
    const inner={x:center.x+vector.x*size*.19,y:center.y+vector.y*size*.19}
    const from=kind==='input'?edge:inner
    const to=kind==='input'?inner:edge
    g.moveTo(from.x,from.y).lineTo(to.x,to.y).stroke({color,width:Math.max(2,size*.065)})
    const sideX=-vector.y*size*.075,sideY=vector.x*size*.075
    const backX=to.x-vector.x*size*.1,backY=to.y-vector.y*size*.1
    g.moveTo(backX+sideX,backY+sideY).lineTo(to.x,to.y).lineTo(backX-sideX,backY-sideY).stroke({color,width:Math.max(2,size*.055)})
  }

  private drawItemGlyph(g:Graphics,itemType:ItemType,center:Point,size:number):void {
    if(itemType==='copperOre'||itemType==='tinOre')g.circle(center.x,center.y,size*.14).fill({color:itemType==='tinOre'?COLORS.paper:COLORS.ore})
    else if(itemType==='copperPlate')g.roundRect(center.x-size*.15,center.y-size*.12,size*.3,size*.24,size*.04).fill({color:COLORS.plate})
    else if(itemType==='circuit'){
      g.roundRect(center.x-size*.16,center.y-size*.12,size*.32,size*.24,size*.03).fill({color:COLORS.circuit})
      g.circle(center.x-size*.07,center.y,size*.025).fill({color:COLORS.paper});g.circle(center.x+size*.07,center.y,size*.025).fill({color:COLORS.paper})
    }else g.roundRect(center.x-size*.13,center.y-size*.13,size*.26,size*.26,size*.04).fill({color:COLORS.plate})
  }

  private connectedDirections(state:SimState,building:Building):{inputs:Building['facing'][];output?:Building['facing']} {
    const inputBelts=connectedInputBelts(state,building.pos)
    const inputs=inputBelts.length?inputBelts.map((belt)=>directionFromTo(building.pos,belt.pos)):[oppositeDirection(building.facing)]
    const outputBelt=connectedOutputBelt(state,building.pos,building.facing)
    return{inputs,output:outputBelt?directionFromTo(building.pos,outputBelt.pos):building.facing}
  }

  private drawBuilding(g:Graphics,building:Building,visualTick:number):void {
    const state=this.state!;const p = this.tileCenter(building.pos); const s = this.tileSize
    if (building.type === 'belt') {
      g.roundRect(p.x-s*.46,p.y-s*.33,s*.92,s*.66,s*.1).fill({ color: COLORS.belt })
      const v = DIRECTION_VECTOR[building.facing]; g.moveTo(p.x-v.x*s*.2,p.y-v.y*s*.2).lineTo(p.x+v.x*s*.2,p.y+v.y*s*.2).stroke({ color: COLORS.paper, width: Math.max(1,s*.06), alpha: .7 })
      g.moveTo(p.x+v.x*s*.2-v.y*s*.1,p.y+v.y*s*.2+v.x*s*.1).lineTo(p.x+v.x*s*.32,p.y+v.y*s*.32).lineTo(p.x+v.x*s*.2+v.y*s*.1,p.y+v.y*s*.2-v.x*s*.1).stroke({ color: COLORS.paper, width: Math.max(1,s*.06), alpha: .7 })
    } else if (building.type === 'oreNode') {
      g.circle(p.x,p.y,s*.38).fill({ color: COLORS.steel }); g.circle(p.x,p.y,s*.22).fill({ color: COLORS.ore })
      const output=connectedOutputBelt(state,building.pos,building.facing)
      this.drawPort(g,p,s,output?directionFromTo(building.pos,output.pos):building.facing,'output')
    } else if (building.type === 'outputPad') {
      g.roundRect(p.x-s*.44,p.y-s*.44,s*.88,s*.88,s*.12).fill({ color: COLORS.pad }); g.circle(p.x,p.y,s*.23).fill({color:COLORS.paper,alpha:.9});this.drawItemGlyph(g,building.itemType,p,s)
      for(const input of this.connectedDirections(state,building).inputs)this.drawPort(g,p,s,input,'input')
    } else if (building.type === 'smelter' || building.type === 'assembler') {
      g.roundRect(p.x-s*.44,p.y-s*.44,s*.88,s*.88,s*.12).fill({ color: COLORS.steel })
      const work = building.workTimer / (building.type === 'smelter' ? TUNING.SMELTER_WORK_TICKS : TUNING.ASSEMBLER_WORK_TICKS)
      g.rect(p.x-s*.28,p.y-s*.12+Math.sin(work*Math.PI*2)*s*.08,s*.56,s*.18).fill({ color: COLORS.brass })
      const angle = visualTick * Math.max(.02, building.recentCycleTicks.length / 100); const wx=p.x+Math.cos(angle)*s*.13, wy=p.y+Math.sin(angle)*s*.13
      g.circle(p.x,p.y,s*.2).stroke({ color: COLORS.dark, width: 2 }); g.moveTo(p.x,p.y).lineTo(wx,wy).stroke({ color: COLORS.dark, width: 2 })
      if (building.starvedTicks > TUNING.BOTTLENECK_TICKS || building.blockedTicks > TUNING.BOTTLENECK_TICKS) { g.circle(p.x+s*.33,p.y-s*.33,s*.14).fill({ color: COLORS.accent }) }
      const ports=this.connectedDirections(state,building)
      for(const input of ports.inputs)this.drawPort(g,p,s,input,'input')
      if(ports.output)this.drawPort(g,p,s,ports.output,'output')
    } else if (building.type === 'arm') {
      g.circle(p.x,p.y,s*.32).fill({ color: COLORS.brass }); g.circle(p.x,p.y,s*.13).fill({ color: COLORS.dark })
      const pair = building.activePair ?? building.program[building.programIndex]
      if (pair) { const hand=this.armHandPoint(building,visualTick);g.moveTo(p.x,p.y).lineTo(hand.x,hand.y).stroke({ color: building.stalled ? COLORS.accent : COLORS.steel, width: s*.13 }) }
    } else if (building.type === 'launcher') {
      const v = DIRECTION_VECTOR[building.facing]; g.roundRect(p.x-s*.4,p.y-s*.32,s*.8,s*.64,s*.12).fill({ color: COLORS.brass }); g.moveTo(p.x,p.y).lineTo(p.x+v.x*s*.42,p.y+v.y*s*.42).stroke({ color: COLORS.dark, width: s*.16 })
      const landing = this.tileCenter(building.landingTile); for (let t=.15;t<1;t+=.18) g.circle(p.x+(landing.x-p.x)*t,p.y+(landing.y-p.y)*t-Math.sin(t*Math.PI)*s*.6,s*.035).fill({ color: COLORS.paper })
      for(const input of this.connectedDirections(state,building).inputs)this.drawPort(g,p,s,input,'input')
    } else if (building.type === 'catcher') {
      g.circle(p.x,p.y,s*.4).stroke({ color: COLORS.brass, width: s*.12 }); g.circle(p.x,p.y,s*.18).fill({ color: COLORS.dark })
      const output=connectedOutputBelt(state,building.pos,building.facing)
      this.drawPort(g,p,s,output?directionFromTo(building.pos,output.pos):building.facing,'output')
    } else if (building.type === 'fan') {
      g.circle(p.x,p.y,s*.4).fill({ color: COLORS.steel }); const active=((visualTick+building.pulsePhase)%building.periodTicks)<building.activeTicks
      for(let i=0;i<3;i++){const a=visualTick*.12+i*Math.PI*2/3;g.moveTo(p.x,p.y).lineTo(p.x+Math.cos(a)*s*.28,p.y+Math.sin(a)*s*.28).stroke({color:COLORS.wind,width:s*.1,alpha:active?1:.4})}
      const v=DIRECTION_VECTOR[building.facing]; for(let i=1;i<5;i++)g.moveTo(p.x+v.x*s*i*.6-v.y*s*.18,p.y+v.y*s*i*.6+v.x*s*.18).lineTo(p.x+v.x*s*i*.6+v.y*s*.18,p.y+v.y*s*i*.6-v.x*s*.18).stroke({color:COLORS.wind,width:2,alpha:active?.75:.22})
    }
  }

  private drawItem(g:Graphics,item:Item,state:SimState,previousState:SimState,alpha:number):void {
    const p=this.itemPoint(item,state,previousState,alpha);if(!p)return
    this.drawItemGlyph(g,item.type,p,this.tileSize)
  }

  private drawMasterWheel(g:Graphics,visualTick:number):void {
    const x=this.offsetX+this.tileSize*.25,y=this.offsetY-this.tileSize*.42,r=this.tileSize*.18,angle=(visualTick%TUNING.BEAT_TICKS)/TUNING.BEAT_TICKS*Math.PI/2
    g.circle(x,y,r).stroke({color:COLORS.brass,width:3});g.moveTo(x,y).lineTo(x+Math.cos(angle)*r,y+Math.sin(angle)*r).stroke({color:COLORS.dark,width:2})
  }
}
