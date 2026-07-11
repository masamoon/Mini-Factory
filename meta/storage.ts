import { TUNING } from '../config'
import type { EditorTool, SimState, SolutionDescriptor } from '../sim'

const SAVE_KEY='mini-factory:saves:v2'
const PROFILE_KEY='mini-factory:profile:v2'

export interface ScoreMetrics { partCount:number; footprint:number; completionTicks:number; fuelConsumed:number; jamTicks:number }
export interface LevelSave { descriptor:SolutionDescriptor;state:SimState;paused:boolean;simulationSpeed?:1|2|4|8|16;selectedTool?:EditorTool;savedAt:number }
export interface Profile { solved:Record<string,{first:ScoreMetrics;best:ScoreMetrics}>;unlockedChapter:number;workshopUnlocked:boolean;gestureGhostSeen:boolean }
export const DEFAULT_PROFILE:Profile={solved:{},unlockedChapter:1,workshopUnlocked:false,gestureGhostSeen:false}

function parse<T>(key:string,fallback:T):T{try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw) as T:fallback}catch{return fallback}}
export function loadProfile():Profile{return parse(PROFILE_KEY,{...DEFAULT_PROFILE,solved:{}})}
export function saveProfile(profile:Profile):void{localStorage.setItem(PROFILE_KEY,JSON.stringify(profile))}
export function loadLevelSave(levelId:string):LevelSave|undefined{return parse<Record<string,LevelSave>>(SAVE_KEY,{})[levelId]}
export function saveLevel(levelId:string,save:LevelSave):void{const saves=parse<Record<string,LevelSave>>(SAVE_KEY,{});saves[levelId]=save;localStorage.setItem(SAVE_KEY,JSON.stringify(saves))}
export function createDebouncedSave(callback:()=>void):()=>void{let timer=0;return()=>{window.clearTimeout(timer);timer=window.setTimeout(callback,TUNING.AUTOSAVE_DEBOUNCE_MS)}}

function better(a:ScoreMetrics,b:ScoreMetrics):ScoreMetrics{return{
  partCount:Math.min(a.partCount,b.partCount),footprint:Math.min(a.footprint,b.footprint),completionTicks:Math.min(a.completionTicks||Infinity,b.completionTicks||Infinity),
  fuelConsumed:Math.min(a.fuelConsumed,b.fuelConsumed),jamTicks:Math.min(a.jamTicks,b.jamTicks)
}}
export function recordVictory(profile:Profile,levelId:string,state:SimState):void{
  const metrics={...state.metrics},existing=profile.solved[levelId]
  profile.solved[levelId]=existing?{first:existing.first,best:better(existing.best,metrics)}:{first:metrics,best:metrics}
  const chapter=Number(levelId.split('.')[0]??1)
  if(levelId.endsWith('.4'))profile.unlockedChapter=Math.max(profile.unlockedChapter,chapter+1)
  if(levelId==='2.4')profile.workshopUnlocked=true
  saveProfile(profile)
}
