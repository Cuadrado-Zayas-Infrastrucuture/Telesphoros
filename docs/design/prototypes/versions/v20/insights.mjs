import {splitMembers,hasOutcome} from './library.mjs'
import {weeks,endpoints,summarize} from './cohorts.mjs'

// A display heuristic for this synthetic preview, never an inference or release rule.
export const displayFloor=10
const titles=['A only','B only','Both']
const ratio=(n,d)=>d?100*n/d:null
const delta=(a,b)=>a==null||b==null?null:a-b
function snapshot(sets,metric,conditioned){
 const groups=sets.map((set,i)=>({name:titles[i],n:set.length,visits:summarize(set,metric)}))
 const coverage=groups.map(g=>({...g,visits:g.visits.map(v=>({...v,rate:ratio(v.count,g.n),yes:v.count,count:g.n}))}))
 const gaps=weeks.map((w,i)=>delta(groups[0].visits[i].rate,groups[1].visits[i].rate))
 const sparse=groups.slice(0,2).some(g=>g.visits.some(v=>v.count<displayFloor))
 const hold=!groups[0].n||!groups[1].n?'No exclusive comparison':conditioned?'Outcome used for selection':sparse?'Sparse follow-up':null
 const peak=hold?null:gaps.reduce((best,gap,i)=>Math.abs(gap)>Math.abs(gaps[best])?i:best,0)
 return {groups,coverage,gaps,peak,hold,changes:groups.map(g=>delta(g.visits.at(-1).rate,g.visits[0].rate))}
}
export function evaluate(data,a,b){
 const {sets}=splitMembers(data,a,b)
 const mix=sets.map(s=>({drug:s.filter(p=>p.drug===0).length,high:s.filter(p=>p.baseline>=5).length,unknown:s.filter(p=>p.plan===null).length}))
 return Object.fromEntries(Object.keys(endpoints).map(metric=>{
  const conditioned=[a,b].some(r=>r[metric]!=='all')
  const retrospective=[a,b].some(r=>hasOutcome(r)||r.min>0)
  const fixed=sets.map(s=>s.filter(p=>weeks.every((w,i)=>typeof p.visits[i]?.[metric]==='boolean')))
  return [metric,{mix,retrospective,conditioned,all:snapshot(sets,metric,conditioned),fixed:snapshot(fixed,metric,conditioned)}]
 }))
}
export function initialState(model,metric,index){
 return {metric,index:model[metric].all.peak??index,mode:'all',tab:'findings',focus:'peak'}
}
// Match supported, complete question intents locally. Never evaluate user text as code.
export function ask(input,current,model){
 const fail=error=>({error})
 const q=input.trim().toLowerCase().replace(/[?!.]+$/,'').replace(/[-–]/g,' ').replace(/\s+/g,' ').trim()
 if(!q||q.length>200)return fail('Ask about a trend, coverage, a research question or an aggregate report.')
 if(/\b(cause|caused|causal|why|significant|statistically|proven|prove|effective|efficacy|safe|significance|predict|p value)\b/.test(q))
  return fail('Descriptive comparisons only. Try “Does the gap hold for the same patients?”')
 if(/\b(sell|consent|profit|revenue|price|pricing|worth|export|names|identifiers|individual|permission|legal|authorized)\b/.test(q))
  return fail('No data release or valuation. Try “What could we license?” for aggregate report ideas.')
 let {tab,mode,metric,index}=current
 let focus='week'
 const numbers=[...q.matchAll(/\b(?:week\s*|w)(\d+)\b/g)].map(m=>Number(m[1]))
 const fullRange=numbers.length===2&&/\bfrom week 2 to week 12\b/.test(q)
 if((numbers.length>1&&!fullRange)||numbers.some(n=>!weeks.includes(n)))return fail('Choose one week from 2, 4, 6, 8, 10 or 12.')
 if(numbers.length)index=weeks.indexOf(numbers.at(-1))
 const measures=[['response',/\b(response|responses|improved|improvement|efficacy)\b/],['symptoms',/\b(symptoms?|side effects?)\b/],['adherence',/\b(adherence|medication taking|taking medication)\b/]].filter(x=>x[1].test(q))
 if(measures.length>1)return fail('Choose one outcome per question.')
 if(measures.length)metric=measures[0][0]
 const fixed=/\b(same patients|all six|complete visits|complete cases|matched patients|fixed cohort)\b/.test(q)
 const all=/\b(available|all patients|everyone)\b/.test(q)
 const peak=/\b(biggest|largest|widest|peak|greatest|strongest|most)\b/.test(q)
 const change=fullRange||/\b(change|changed|changes|trend|trends|over time|from start to finish)\b/.test(q)
 const overlap=/\b(overlap|shared|in both|common)\b/.test(q)
 const quality=overlap||/\b(coverage|missing|missed|assessed|quality|reliable|bias|data gaps?|follow up|lost|returned)\b/.test(q)
 const research=/\b(research|study|investigate|hypothesis|explore next)\b/.test(q)
 const brief=/\boutcome brief\b/.test(q)
 const commercial=brief||/\b(commercial|commercialization|license|licensing|licensed|partner|benchmark|product|aggregate report)\b/.test(q)
 if([quality,research,commercial].filter(Boolean).length>1||fixed&&all||peak&&(numbers.length||quality||change))return fail('Ask one question at a time. Try “Largest response gap?”')
 if(!q.split(' ').every(word=>/^(?:please|where|you|more|less|higher|lower|has|show|tell|me|us|what|how|compare|did|do|could|can|we|should|is|are|be|our|the|a|an|which|when|was|were|does|this|these|there|about|by|and|of|for|in|at|with|between|many|much|only|to|it|from|any|through|over|time|start|finish|hold|still|using|look|like|next|on|during|had|suggest|support|after|remains?|see|find|generate|possible|report|brief|opportunities|idea|ideas|questions?|available|answers?|complete|fixed|all|matched|same|patients?|six|cases|visits?|everyone|groups?|cohorts?|a|b|both|comparison|difference|gap|gaps|outcomes?|treatment|rates?|reported|biggest|largest|widest|peak|strongest|greatest|most|changes?|changed|trends?|response|responses|improved|improvement|symptoms?|side|effects?|adherence|medication|taking|follow|up|week|w|2|4|6|8|10|12|w2|w4|w6|w8|w10|w12|overlap|shared|common|coverage|missing|missed|assessed|quality|reliable|bias|data|lost|returned|research|study|investigate|hypothesis|explore|commercial|commercialization|license|licensing|licensed|partner|benchmark|product|aggregate)$/.test(word)))
  return fail('Unsupported question. Try “Symptoms at week 8” or “Show visit coverage”.')
 if(!numbers.length&&/\bweek\b/.test(q)&&!peak)return fail('Specify one follow-up week, such as week 6.')
 if(!numbers.length&&!measures.length&&!fixed&&!all&&!peak&&!quality&&!change&&!research&&!commercial&&!/\b(gap|difference)\b/.test(q))return fail('Try “Largest gap?”, “Missing outcomes?” or “Research opportunities?”')
 if(quality){tab='quality';focus=overlap?'overlap':'coverage'}
 else if(research)tab='research'
 else if(commercial){tab='commercial';focus=brief?'brief':'coverage'}
 else if(measures.length||fixed||all||peak||change||/\b(gap|difference)\b/.test(q))tab='findings'
 if(fixed)mode='fixed'
 if(all)mode='all'
 if(peak){index=model[metric][mode].peak??index;focus='peak'}
 else if(change)focus='change'
 else if(fixed||all)focus='sensitivity'
 return {tab,mode,metric,index,focus}
}
