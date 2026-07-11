import { describe, expect, it } from 'vitest'
import { getLevel } from '../levels'
import { REFERENCE_SOLUTIONS } from '../levels/referenceSolutions'
import { createInitialState, runTicks, stateHash, step, TUNING, validateDescriptor, type LevelDefinition, type SolutionDescriptor } from '.'

const emptyLevel=(overrides:Partial<LevelDefinition>={}):LevelDefinition=>({id:'test',name:'Test',chapter:0,teaches:'mechanical test',grid:{w:12,h:8},terrain:[],fixedParts:[],environment:[],allowedParts:['motor','smallGear','largeGear','shaft','crank','rod','slider','spring','conveyor'],...overrides})
const solution=(parts:SolutionDescriptor['parts'],connections:SolutionDescriptor['connections']=[],levelId='test'):SolutionDescriptor=>({v:2,levelId,parts,connections})

describe('deterministic v2 simulation',()=>{
  it('produces an identical replay without mutating its input',()=>{const initial=createInitialState(getLevel('1.4'),REFERENCE_SOLUTIONS['1.4']!);const snapshot=structuredClone(initial),a=runTicks(initial,1000),b=runTicks(initial,1000);expect(initial).toEqual(snapshot);expect(a).toEqual(b);expect(stateHash(a)).toMatch(/^[0-9a-f]{8}$/)})

  it('reverses touching gears and applies the 2:1 speed ratio',()=>{
    const level=emptyLevel({fixedParts:[{id:'motor',type:'motor',pos:[0,3]}]})
    const state=step(createInitialState(level,solution([{id:'small',type:'smallGear',pos:[1,3]},{id:'large',type:'largeGear',pos:[2,2]}])))
    expect(state.parts.find((part)=>part.id==='small')).toMatchObject({powered:true,speed:-24,direction:-1})
    expect(state.parts.find((part)=>part.id==='large')).toMatchObject({powered:true,speed:12,direction:1})
  })

  it('shares rotation through a shaft without reversing it',()=>{
    const level=emptyLevel({fixedParts:[{id:'motor',type:'motor',pos:[0,0]}]})
    const descriptor=solution([{id:'line',type:'conveyor',pos:[5,1],path:[[5,1],[6,1]]}],[{id:'shaft',type:'shaft',from:{partId:'motor',pin:'axle'},to:{partId:'line',pin:'drive'}}])
    const state=step(createInitialState(level,descriptor));expect(state.parts.find((part)=>part.id==='line')).toMatchObject({powered:true,speed:24});expect(state.connections[0]).toMatchObject({active:true})
  })

  it('requires a shaft to drive a standalone crank',()=>{
    const level=emptyLevel({fixedParts:[{id:'motor',type:'motor',pos:[0,0]}]})
    const parts=[{id:'crank',type:'crank' as const,pos:[4,2] as [number,number]}]
    expect(step(createInitialState(level,solution(parts))).parts.find((part)=>part.id==='crank')?.powered).toBe(false)
    const connected=solution(parts,[{id:'shaft',type:'shaft',from:{partId:'motor',pin:'axle'},to:{partId:'crank',pin:'axle'}}])
    expect(step(createInitialState(level,connected)).parts.find((part)=>part.id==='crank')).toMatchObject({powered:true,speed:24})
  })

  it('converts a crank phase into slider motion through a rod',()=>{
    const level=emptyLevel({fixedParts:[{id:'motor',type:'motor',pos:[0,3]}]})
    const descriptor=solution([{id:'gear',type:'smallGear',pos:[1,3]},{id:'crank',type:'crank',pos:[1,3],mountedOn:'gear'},{id:'slider',type:'slider',pos:[5,3]}],[{id:'rod',type:'rod',from:{partId:'crank',pin:'pin'},to:{partId:'slider',pin:'slide'}}])
    const state=runTicks(createInitialState(level,descriptor),10),slider=state.parts.find((part)=>part.id==='slider');expect(slider?.powered).toBe(true);expect(slider?.linearPosition).toBeGreaterThan(0)
  })

  it('returns an undriven slider toward rest with a spring',()=>{
    const level=emptyLevel({environment:[{id:'anchor',type:'anchor',pos:[1,1]}]})
    const descriptor=solution([{id:'slider',type:'slider',pos:[3,1]}],[{id:'spring',type:'spring',from:{partId:'anchor',pin:'anchor'},to:{partId:'slider',pin:'input'}}])
    const initial=createInitialState(level,descriptor);initial.parts.find((part)=>part.id==='slider')!.linearPosition=800
    expect(step(initial).parts.find((part)=>part.id==='slider')?.linearPosition).toBe(680)
  })

  it('makes the Rocker Pump necessary through rod reach and terminal pistons',()=>{
    const direct=solution([{id:'pump-piston',type:'slider',pos:[9,3],facing:'E'}],[{id:'direct-rod',type:'rod',from:{partId:'crank',pin:'pin'},to:{partId:'pump-piston',pin:'slide'}}],'1.4')
    expect(validateDescriptor(getLevel('1.4'),direct)).toContain('direct-rod exceeds reach')
    const pistonRelay=solution([
      {id:'relay-piston',type:'slider',pos:[5,3],facing:'E'},{id:'pump-piston',type:'slider',pos:[9,3],facing:'E'}
    ],[
      {id:'first-rod',type:'rod',from:{partId:'crank',pin:'pin'},to:{partId:'relay-piston',pin:'slide'}},
      {id:'second-rod',type:'rod',from:{partId:'relay-piston',pin:'pin'},to:{partId:'pump-piston',pin:'slide'}}
    ],'1.4')
    expect(validateDescriptor(getLevel('1.4'),pistonRelay)).toContain('second-rod needs a crank, cam, or rocker driving a piston or rocker')
    expect(runTicks(createInitialState(getLevel('1.4'),REFERENCE_SOLUTIONS['1.4']!),1000).goal.victory).toBe(true)
  })

  it('slows under a heavy load and jams above the torque budget',()=>{
    const base={fixedParts:[{id:'motor',type:'motor' as const,pos:[0,3] as [number,number]}]}
    const descriptor=solution([{id:'gear',type:'smallGear',pos:[1,3]},{id:'crank',type:'crank',pos:[1,3],mountedOn:'gear'},{id:'slider',type:'slider',pos:[5,3]}],[{id:'rod',type:'rod',from:{partId:'crank',pin:'pin'},to:{partId:'slider',pin:'slide'}}])
    const slow=step(createInitialState(emptyLevel({...base,environment:[{id:'weight',type:'weight',pos:[5,3],load:30}]}),descriptor))
    expect(Math.abs(slow.parts.find((part)=>part.id==='motor')!.speed)).toBeLessThan(24)
    const jammed=step(createInitialState(emptyLevel({...base,environment:[{id:'weight',type:'weight',pos:[5,3],load:60}]}),descriptor))
    expect(jammed.parts.find((part)=>part.id==='motor')).toMatchObject({speed:0,jamReason:'overloaded'})
    expect(jammed.connections[0]).toMatchObject({jamReason:'overloaded'})
  })

  it('reports a blocked slider path as a deterministic jam',()=>{
    const level=emptyLevel({fixedParts:[{id:'motor',type:'motor',pos:[0,3]}],environment:[{id:'block',type:'blocker',pos:[6,3]}]})
    const descriptor=solution([{id:'gear',type:'smallGear',pos:[1,3]},{id:'crank',type:'crank',pos:[1,3],mountedOn:'gear'},{id:'slider',type:'slider',pos:[5,3],facing:'E'}],[{id:'rod',type:'rod',from:{partId:'crank',pin:'pin'},to:{partId:'slider',pin:'slide'}}])
    const state=runTicks(createInitialState(level,descriptor),30);expect(state.parts.find((part)=>part.id==='slider')?.jamReason).toBe('blocked');expect(state.metrics.jamTicks).toBeGreaterThan(0)
  })

  it('moves physical fuel into a burner and consumes it',()=>{const state=runTicks(createInitialState(getLevel('2.3'),REFERENCE_SOLUTIONS['2.3']!),400);expect(state.metrics.fuelConsumed).toBeGreaterThan(0);expect(state.parts.find((part)=>part.id==='burner')?.powered).toBe(true);expect(state.resources.length).toBeLessThanOrEqual(12)})

  it('keeps a loaded press conveyor moving with ordinary production cargo',()=>{
    const level=emptyLevel({fixedParts:[{id:'motor',type:'motor',pos:[0,3]}],environment:[{id:'die',type:'pressDie',pos:[4,1],load:10}]})
    const descriptor=solution([
      {id:'line',type:'conveyor',pos:[1,1],path:[[1,1],[2,1],[3,1],[4,1],[5,1],[6,1],[7,1],[8,1]]},
      {id:'crank',type:'crank',pos:[4,3]},{id:'ram',type:'slider',pos:[4,2],facing:'N'}
    ],[
      {id:'belt-drive',type:'shaft',from:{partId:'motor',pin:'axle'},to:{partId:'line',pin:'drive'}},
      {id:'crank-drive',type:'shaft',from:{partId:'motor',pin:'axle'},to:{partId:'crank',pin:'axle'}},
      {id:'press-rod',type:'rod',from:{partId:'crank',pin:'pin'},to:{partId:'ram',pin:'slide'}}
    ])
    const initial=createInitialState(level,descriptor);initial.resources=Array.from({length:7},(_,index)=>({id:`cargo-${index}`,type:index<5?'stampedPart' as const:'blank' as const,mass:index<5?4:3,location:{kind:'onConveyor' as const,partId:'line',pathIndex:index,progress:0}}))
    const state=step(initial),motor=state.parts.find((part)=>part.id==='motor'),line=state.parts.find((part)=>part.id==='line');expect(motor).toMatchObject({torqueDemand:35,torqueAvailable:48,jamReason:undefined});expect(line?.speed).not.toBe(0)
  })

  it('queues blanks at a press and stamps only one item per stroke',()=>{
    const initial=createInitialState(getLevel('2.2'),REFERENCE_SOLUTIONS['2.2']!),line=initial.parts.find((part)=>part.id==='line')!,dieIndex=line.path.findIndex((point)=>point.x===5&&point.y===2)
    initial.resources=Array.from({length:3},(_,index)=>({id:`queued-${index}`,type:'blank' as const,mass:3,location:{kind:'onConveyor' as const,partId:line.id,pathIndex:dieIndex,progress:0}}));initial.nextResourceId=4
    let state=initial;for(let ticks=0;ticks<40&&state.goal.processed===0;ticks++)state=step(state)
    expect(state.goal.processed).toBe(1);expect(state.resources.filter((resource)=>resource.type==='stampedPart')).toHaveLength(1)
    state=runTicks(state,5);expect(state.goal.processed).toBe(1)
  })

  it('drains a legacy stack of stamped parts from the post-die belt cell',()=>{
    const initial=createInitialState(getLevel('2.2'),REFERENCE_SOLUTIONS['2.2']!),line=initial.parts.find((part)=>part.id==='line')!,postDieIndex=line.path.findIndex((point)=>point.x===6&&point.y===2)
    initial.resources=Array.from({length:5},(_,index)=>({id:`stacked-${index}`,type:'stampedPart' as const,mass:4,location:{kind:'onConveyor' as const,partId:line.id,pathIndex:postDieIndex,progress:0}}));initial.nextResourceId=6;initial.environment.find((entry)=>entry.id==='blank-source')!.cooldown=999
    const state=runTicks(initial,120),bin=state.environment.find((entry)=>entry.id==='bin')!;expect(bin.delivered.stampedPart).toBe(5)
  })

  it('shares drive and cargo across adjacent conveyor modules',()=>{
    const level=emptyLevel({fixedParts:[{id:'motor',type:'motor',pos:[0,3]}],environment:[{id:'bin',type:'outputBin',pos:[5,1]}]})
    const descriptor=solution([
      {id:'main-line',type:'conveyor',pos:[1,1],path:[[1,1],[2,1],[3,1]]},
      {id:'last-tile',type:'conveyor',pos:[4,1],path:[[4,1]]}
    ],[{id:'belt-drive',type:'shaft',from:{partId:'motor',pin:'axle'},to:{partId:'main-line',pin:'drive'}}])
    const initial=createInitialState(level,descriptor);initial.resources=[{id:'part',type:'stampedPart',mass:4,location:{kind:'onConveyor',partId:'main-line',pathIndex:2,progress:0}}]
    const state=runTicks(initial,30),lastTile=state.parts.find((part)=>part.id==='last-tile'),bin=state.environment.find((entry)=>entry.id==='bin')!;expect(lastTile).toMatchObject({powered:true});expect(bin.delivered.stampedPart).toBe(1)
  })

  it('moves only the Reduction Hoist fixed ram, sensor, and guided load together',()=>{const state=runTicks(createInitialState(getLevel('1.2'),REFERENCE_SOLUTIONS['1.2']!),70),slider=state.parts.find((part)=>part.id==='hoist-ram'),sensor=state.environment.find((entry)=>entry.id==='lift'),weight=state.environment.find((entry)=>entry.id==='weight');expect(slider).toMatchObject({facing:'N',fixed:true});expect(sensor?.partId).toBe('hoist-ram');expect(sensor?.value).toBe(slider?.linearPosition);expect(weight?.value).toBe(slider?.linearPosition);expect(weight?.value).toBeGreaterThan(0)})

  it('keeps both opposed crank-to-piston rods at fixed physical lengths',()=>{
    let state=createInitialState(getLevel('1.3'),REFERENCE_SOLUTIONS['1.3']!),expectedLengths:Record<string,number>={}
    for(let tick=0;tick<80;tick++){
      state=step(state);const crank=state.parts.find((part)=>part.id==='crank')!,angle=(crank.phase+crank.phaseOffset)/TUNING.ANGLE_UNITS*Math.PI*2
      const pin={x:crank.pos.x+Math.cos(angle)*TUNING.CRANK_THROW_TILES,y:crank.pos.y+Math.sin(angle)*TUNING.CRANK_THROW_TILES}
      for(const id of ['north-piston','south-piston']){const slider=state.parts.find((part)=>part.id===id)!,sign=slider.facing==='N'?-1:1,head={x:slider.pos.x,y:slider.pos.y+sign*slider.linearPosition/1000*TUNING.SLIDER_STROKE_TILES},length=Math.hypot(head.x-pin.x,head.y-pin.y);expectedLengths[id]??=length;expect(length).toBeCloseTo(expectedLengths[id],2)}
    }
  })
})

describe('v2 descriptor validation',()=>{
  it('rejects duplicate ids, invalid large footprints, incompatible pins, and long rods',()=>{
    const level=emptyLevel({grid:{w:6,h:6}})
    expect(validateDescriptor(level,solution([{id:'same',type:'smallGear',pos:[1,1]},{id:'same',type:'largeGear',pos:[5,5]}]))).toEqual(expect.arrayContaining([expect.stringContaining('Duplicate id'),expect.stringContaining('outside')]))
    expect(validateDescriptor(level,solution([{id:'a',type:'smallGear',pos:[0,0]},{id:'b',type:'slider',pos:[5,5]}],[{id:'bad',type:'shaft',from:{partId:'a',pin:'axle'},to:{partId:'b',pin:'slide'}}]))).toContain('bad needs two rotary endpoints')
    expect(validateDescriptor(level,solution([{id:'a',type:'crank',pos:[0,0],mountedOn:'gear'},{id:'gear',type:'smallGear',pos:[0,0]},{id:'b',type:'slider',pos:[5,5]}],[{id:'long',type:'rod',from:{partId:'a',pin:'pin'},to:{partId:'b',pin:'slide'}}]))).toContain('long exceeds reach')
    expect(validateDescriptor(level,solution([{id:'gear',type:'smallGear',pos:[1,1]},{id:'remote',type:'cam',pos:[4,1],mountedOn:'gear'}]))).toContain('remote must share an anchor with gear')
  })

  it('rejects a sideways crank driving a vertical piston',()=>{
    const descriptor=solution([{id:'crank',type:'crank',pos:[3,3]},{id:'piston',type:'slider',pos:[4,3],facing:'N'}],[{id:'sideways',type:'rod',from:{partId:'crank',pin:'pin'},to:{partId:'piston',pin:'slide'}}])
    expect(validateDescriptor(emptyLevel(),descriptor)).toContain('sideways piston must be in line with and face away from its crank')
  })
})

describe('workshop scale',()=>{
  it('keeps a 60-part, 40-resource snapshot deterministic and responsive',()=>{
    const level=emptyLevel({id:'workshop-scale',grid:{w:15,h:11},workshop:true,allowedParts:['smallGear']})
    const parts=Array.from({length:60},(_,index)=>({id:`g${index}`,type:'smallGear' as const,pos:[index%15,Math.floor(index/15)] as [number,number]}))
    const initial=createInitialState(level,solution(parts,[],'workshop-scale'))
    initial.resources=Array.from({length:40},(_,index)=>({id:`r${index}`,type:'blank' as const,mass:3,location:{kind:'ground' as const,pos:{x:index%15,y:6+Math.floor(index/15)}}}))
    const started=performance.now(),first=runTicks(initial,100),elapsed=performance.now()-started,second=runTicks(initial,100)
    expect(second).toEqual(first);expect(elapsed).toBeLessThan(1500)
  })
})
