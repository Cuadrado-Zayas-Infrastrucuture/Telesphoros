import {summarize,endpoints,weeks,groupLabels} from './cohorts.mjs'
export const base={drug:'all',plan:'all',low:0,high:10,week:5,min:0,response:'all',symptoms:'all',adherence:'all'}
export const examples=[
 ['plan','PGx plan implemented',{plan:'0'}],
 ['score','Higher baseline symptoms',{low:5}],
 ['other','PGx plan not implemented',{plan:'1'}],
 ['complete','Six follow-up visits',{min:6}]
].map(([id,name,changes])=>({id,name,rules:{...base,...changes}}))
export const hasOutcome=r=>Object.keys(endpoints).some(k=>r[k]!=='all')
export function matches(p,r){
 if(r.drug!=='all'&&String(p.drug)!==r.drug)return false
 if(r.plan!=='all'&&String(p.plan??'unknown')!==r.plan)return false
 if(p.baseline<r.low||p.baseline>r.high||p.visits.filter(Boolean).length<r.min)return false
 const v=p.visits[r.week]
 return Object.keys(endpoints).every(k=>r[k]==='all'||(!!v&&r[k]===(v[k]==null?'unknown':v[k]?'yes':'no')))
}
export function splitMembers(data,a,b){
 const sets=[[],[],[]]
 let neither=0
 for(const p of data){
  const key=Number(matches(p,a))+2*Number(matches(p,b))
  if(key)sets[key-1].push(p)
  else neither++
 }
 return {sets,neither}
}
export function partition(data,a,b,metric){
 const {sets,neither}=splitMembers(data,a,b)
 const groups=sets.map((s,i)=>({name:['A only','B only','Both'][i],n:s.length,visits:summarize(s,metric)}))
 return {groups,union:data.length-neither,neither}
}
export const options={
 drug:[['all','All medications'],['0','Clopidogrel / CYP2C19'],['1','Simvastatin / SLCO1B1']],
 plan:[['all','Any status'],['0','Implemented'],['1','Not implemented'],['unknown','Unknown status']],
 response:[['all','Any response'],['yes','Improved'],['no','No improvement'],['unknown','Unknown response']],
 symptoms:[['all','Any status'],['yes','Symptoms reported'],['no','No symptoms reported'],['unknown','Symptoms unknown']],
 adherence:[['all','Any status'],['yes','Taking medication'],['no','Not taking medication'],['unknown','Taking status unknown']]
}
export function explain(r){
 const terms=[]
 if(r.drug!=='all')terms.push(groupLabels.drug[+r.drug])
 if(r.plan!=='all')terms.push(['Plan implemented','Plan not implemented'][+r.plan]||'Plan status unknown')
 if(r.low!==0||r.high!==10)terms.push('Baseline score '+(r.low===r.high?r.low:r.low+'–'+r.high)+' out of 10')
 if(r.min)terms.push('At least '+r.min+(r.min===1?' visit':' visits'))
 const follow=Object.keys(endpoints).filter(k=>r[k]!=='all').map(k=>options[k].find(([id])=>id===r[k])[1])
 if(follow.length)terms.push('Week '+weeks[r.week]+' / '+follow.join(', '))
 return terms.join(' / ')||'All 480 synthetic patients'
}
export const storageKey='telesphoros.sketch.cohorts.v20'
const inRange=(v,limit)=>Number.isInteger(v)&&v>=0&&v<=limit
function validRules(r){
 return r&&Object.keys(r).length===Object.keys(base).length&&Object.entries(options).every(([name,list])=>list.some(([v])=>r[name]===v))&&
  inRange(r.low,10)&&inRange(r.high,10)&&r.low<=r.high&&inRange(r.min,weeks.length)&&inRange(r.week,weeks.length-1)
}
export const pack=items=>JSON.stringify({version:1,items})
export function decode(raw){
 const data=JSON.parse(raw)
 const names=new Set(examples.map(c=>c.name.toLowerCase())),ids=new Set()
 if(data?.version!==1||!Array.isArray(data.items))throw Error('Unknown format')
 return data.items.map(c=>{
  if(typeof c?.id!=='string'||!/^u-[a-z0-9-]{1,64}$/.test(c.id)||ids.has(c.id)||typeof c.name!=='string'||!c.name.trim()||c.name!==c.name.trim()||c.name.length>56||names.has(c.name.toLowerCase())||!validRules(c.rules))throw Error('Invalid definition')
  names.add(c.name.toLowerCase());ids.add(c.id)
  return {id:c.id,name:c.name,rules:c.rules}
 })
}
export function makeLibrary(getStore=()=>localStorage){
 let items=[],raw=null,temporary=false
 try{
  raw=getStore().getItem(storageKey)
  if(raw!==null)items=decode(raw)
  else {const previous=getStore().getItem('telesphoros.sketch.cohorts.v1');if(previous!==null)items=decode(previous)}
 }catch{temporary=true}
 return {
  get temporary(){return temporary},
  get items(){return items},
  save(next){
   const value=pack(next),checked=decode(value)
   if(!temporary){
    try{
     const store=getStore()
     if(store.getItem(storageKey)!==raw)return 'changed'
     store.setItem(storageKey,value)
     raw=value
    }catch{temporary=true}
   }
   items=checked
   return temporary?'temporary':'saved'
  }
 }
}
