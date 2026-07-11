import level11 from './1.1.json'
import level12 from './1.2.json'
import level13 from './1.3.json'
import level14 from './1.4.json'
import level21 from './2.1.json'
import level22 from './2.2.json'
import level23 from './2.3.json'
import level24 from './2.4.json'
import level31 from './3.1.json'
import level32 from './3.2.json'
import level33 from './3.3.json'
import level34 from './3.4.json'
import level41 from './4.1.json'
import level42 from './4.2.json'
import level43 from './4.3.json'
import level44 from './4.4.json'
import workshop from './workshop.json'
import type { LevelDefinition } from '../sim'

export const LEVELS=[level11,level12,level13,level14,level21,level22,level23,level24,level31,level32,level33,level34,level41,level42,level43,level44] as unknown as LevelDefinition[]
export const WORKSHOP=workshop as unknown as LevelDefinition
export const LEVEL_BY_ID=new Map([...LEVELS,WORKSHOP].map((level)=>[level.id,level]))
export function getLevel(id:string):LevelDefinition{const level=LEVEL_BY_ID.get(id);if(!level)throw new Error(`Unknown level ${id}`);return level}
