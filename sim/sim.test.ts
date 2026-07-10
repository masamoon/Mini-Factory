import { describe, expect, it } from 'vitest'
import { getLevel } from '../levels'
import { REFERENCE_SOLUTIONS } from '../levels/referenceSolutions'
import { createInitialState, runTicks, stateHash, step, type LevelDefinition, type SolutionDescriptor } from '.'

describe('deterministic simulation', () => {
  it('produces bit-identical state after 1,000 ticks', () => {
    const level=getLevel('1.1'),descriptor=REFERENCE_SOLUTIONS['1.1']!
    const first=runTicks(createInitialState(level,descriptor),1000)
    const second=runTicks(createInitialState(level,descriptor),1000)
    expect(second).toEqual(first)
    expect(stateHash(first)).toMatch(/^[0-9a-f]{8}$/)
  })

  it('never mutates the input state', () => {
    const initial=createInitialState(getLevel('1.1'),REFERENCE_SOLUTIONS['1.1']!)
    const snapshot=structuredClone(initial);step(initial);expect(initial).toEqual(snapshot)
  })

  it('holds minimum belt spacing', () => {
    let state=runTicks(createInitialState(getLevel('1.1'),REFERENCE_SOLUTIONS['1.1']!),300)
    for(let tick=0;tick<100;tick++){state=step(state);for(const belt of state.buildings.filter((building)=>building.type==='belt')){const progress=state.items.filter((item)=>item.location.kind==='onBelt'&&item.location.tileX===belt.pos.x&&item.location.tileY===belt.pos.y).map((item)=>item.location.kind==='onBelt'?item.location.progress:0).sort((a,b)=>a-b);for(let index=1;index<progress.length;index++)expect(progress[index]!-progress[index-1]!).toBeGreaterThanOrEqual(3)}}
  })

  it('runs the chapter 1 merge reference at 20/min or better', () => {
    const state=runTicks(createInitialState(getLevel('1.3'),REFERENCE_SOLUTIONS['1.3']!),3000)
    expect(state.metrics.bestRate).toBeGreaterThanOrEqual(20)
  })
})

describe('phase order', () => {
  it('spawns before belts advance', () => {
    const level:LevelDefinition={id:'order',name:'Order',chapter:0,teaches:'tick order',grid:{w:3,h:1},terrain:[],fixed:[{type:'oreNode',item:'copperOre',pos:[0,0],facing:'E'},{type:'outputPad',item:'copperOre',pos:[2,0],facing:'E',goalPerMin:1}],allowedVerbs:['belt'],histogramMetrics:['rate']}
    const descriptor:SolutionDescriptor={v:1,levelId:'order',placements:[{type:'belt',pos:[1,0],facing:'E'}]}
    const state=step(createInitialState(level,descriptor));const item=state.items[0]
    expect(item?.location.kind).toBe('onBelt');if(item?.location.kind==='onBelt')expect(item.location.progress).toBe(1)
  })
})

describe('swing arms',()=>{
  it('picks up an item anywhere on a diagonally adjacent source belt',()=>{
    const level:LevelDefinition={id:'diagonal-arm',name:'Diagonal arm',chapter:0,teaches:'diagonal pickup',grid:{w:3,h:3},terrain:[],fixed:[],allowedVerbs:['belt','arm'],histogramMetrics:['rate']}
    const descriptor:SolutionDescriptor={v:1,levelId:level.id,placements:[
      {type:'belt',pos:[0,0],facing:'E'},
      {type:'arm',pos:[1,1],program:[[[0,0],[2,2]]]}
    ]}
    const initial=createInitialState(level,descriptor)
    const arm=initial.buildings.find((building)=>building.type==='arm')
    initial.items.push({id:initial.nextEntityId++,type:'copperOre',mass:2,location:{kind:'onBelt',tileX:0,tileY:0,progress:0}})
    const state=step(initial)
    expect(state.items[0]?.location).toEqual({kind:'heldByArm',armId:arm?.id})
  })
})

describe('visual belt connectivity',()=>{
  it('lets an ore node auto-connect to an outward belt on another side',()=>{
    const level:LevelDefinition={id:'ore-port',name:'Ore port',chapter:0,teaches:'visible output',grid:{w:3,h:3},terrain:[],fixed:[{type:'oreNode',item:'copperOre',pos:[1,1],facing:'E'}],allowedVerbs:['belt'],histogramMetrics:['rate']}
    const descriptor:SolutionDescriptor={v:1,levelId:level.id,placements:[{type:'belt',pos:[1,0],facing:'N'}]}
    const state=step(createInitialState(level,descriptor))
    expect(state.items).toHaveLength(1)
    expect(state.items[0]?.location).toMatchObject({kind:'onBelt',tileX:1,tileY:0})
  })

  it('feeds a smelter from any adjacent belt visibly pointing into it',()=>{
    const level:LevelDefinition={id:'machine-input',name:'Machine input',chapter:0,teaches:'visible input',grid:{w:3,h:3},terrain:[],fixed:[{type:'smelter',pos:[1,1],facing:'E'}],allowedVerbs:['belt'],histogramMetrics:['rate']}
    const descriptor:SolutionDescriptor={v:1,levelId:level.id,placements:[{type:'belt',pos:[1,0],facing:'S'},{type:'belt',pos:[2,1],facing:'E'}]}
    const initial=createInitialState(level,descriptor)
    initial.items.push({id:initial.nextEntityId++,type:'copperOre',mass:2,location:{kind:'onBelt',tileX:1,tileY:0,progress:9}})
    const state=step(initial)
    const smelter=state.buildings.find((building)=>building.type==='smelter')
    expect(smelter?.type).toBe('smelter')
    if(smelter?.type==='smelter')expect(smelter.workTimer).toBe(1)
  })

  it('auto-connects a machine output when its authored output belt is absent',()=>{
    const level:LevelDefinition={id:'machine-output',name:'Machine output',chapter:0,teaches:'visible output',grid:{w:3,h:3},terrain:[],fixed:[{type:'smelter',pos:[1,1],facing:'E'}],allowedVerbs:['belt'],histogramMetrics:['rate']}
    const descriptor:SolutionDescriptor={v:1,levelId:level.id,placements:[{type:'belt',pos:[1,2],facing:'S'}]}
    const initial=createInitialState(level,descriptor)
    const smelter=initial.buildings.find((building)=>building.type==='smelter')
    const itemId=initial.nextEntityId++
    initial.items.push({id:itemId,type:'copperPlate',mass:3,location:{kind:'inBuffer',buildingId:smelter!.id,slotIndex:0,buffer:'output'}})
    if(smelter?.type==='smelter')smelter.output.push(itemId)
    const state=step(initial)
    expect(state.items.find((item)=>item.id===itemId)?.location).toMatchObject({kind:'onBelt',tileX:1,tileY:2})
  })

  it('lets an output pad consume from any adjacent inbound belt',()=>{
    const level:LevelDefinition={id:'pad-input',name:'Pad input',chapter:0,teaches:'visible sink input',grid:{w:3,h:3},terrain:[],fixed:[{type:'outputPad',item:'copperOre',pos:[1,1],facing:'E',goalPerMin:1}],allowedVerbs:['belt'],histogramMetrics:['rate']}
    const descriptor:SolutionDescriptor={v:1,levelId:level.id,placements:[{type:'belt',pos:[1,0],facing:'S'}]}
    const initial=createInitialState(level,descriptor)
    initial.items.push({id:initial.nextEntityId++,type:'copperOre',mass:2,location:{kind:'onBelt',tileX:1,tileY:0,progress:9}})
    const state=step(initial)
    const pad=state.buildings.find((building)=>building.type==='outputPad')
    expect(pad?.type==='outputPad'?pad.totalDelivered:0).toBe(1)
  })
})
