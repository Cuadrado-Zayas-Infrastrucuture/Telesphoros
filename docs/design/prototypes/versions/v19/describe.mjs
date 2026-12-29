import {base,hasOutcome} from './library.mjs'
import {weeks} from './cohorts.mjs'
// Offline preview. Accept only complete, supported phrases. Never drop an unrecognized constraint.
export const ideas=[
 'Clopidogrel patients with the PGx plan implemented, baseline score 5 to 10 and at least 4 visits',
 'Simvastatin patients who reported symptoms at week 8',
 'PGx plan not implemented and not taking medication at week 12'
]
export function interpret(text){
 let tail=text.trim().toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/[.?!]$/,'').trim()
 const rules={},fail=error=>({error})
 const example='Use one medication, a plan status, a baseline score or a follow-up rule.'
 if(!tail||tail.length>400)return fail(example)
 if(/\bor\b(?! more visits)/.test(tail))return fail('Use one group at a time. Save separate cohorts for alternatives.')
 if(/\bimproved symptoms\b/.test(tail))return fail('Choose improved response or symptoms reported and include a week.')
 if(/\b(?:age|aged|years old|male|female|women|men|phenotype|metabolizers?|genotype|cyp\w*|slco\w*)\b/.test(tail))return fail('Demographics and genetic results are unavailable. Try a medication or PGx plan status.')
 const terms=[
  [/^(clopidogrel|simvastatin)\b/,m=>({drug:m[1]==='clopidogrel'?'0':'1'})],
  [/^(?:pgx )?plan (?:was |is )?(not implemented|implemented|unknown)\b/,m=>({plan:m[1]==='implemented'?'0':m[1]==='unknown'?'unknown':'1'})],
  [/^unknown (?:pgx )?plan status\b/,()=>({plan:'unknown'})],
  [/^(not implemented|implemented)\b/,m=>({plan:m[1]==='implemented'?'0':'1'})],
  [/^baseline (?:symptom )?scores? (?:of |from |between )?(\d+)\s*(?:-|to|and)\s*(\d+)\b/,m=>({low:+m[1],high:+m[2]})],
  [/^baseline (?:symptom )?score (?:of )?(\d+)\+/,m=>({low:+m[1]})],
  [/^baseline (?:symptom )?score (at least|at most|above|below|>=|<=|>|<)\s*(\d+)\b/,m=>['at least','above','>=','>'].includes(m[1])?{low:+m[2]+Number(['above','>'].includes(m[1]))}:{high:+m[2]-Number(['below','<'].includes(m[1]))}],
  [/^baseline (?:symptom )?score (?:of )?(\d+)\b/,m=>({low:+m[1],high:+m[1]})],
  [/^at least (\d+) (?:follow[- ]up )?visits?\b/,m=>({min:+m[1]})],
  [/^(\d+)(?: or more|\+) visits?\b/,m=>({min:+m[1]})],
  [/^(?:all )?(?:six|6) (?:follow[- ]up )?visits\b/,()=>({min:6})],
  [/^week\s*(\d+)\b/,m=>({week:weeks.indexOf(+m[1])})],
  [/^(?:no improvement|did not improve|not improved)\b/,()=>({response:'no'})],
  [/^(?:improved(?: response)?|response improved)\b/,()=>({response:'yes'})],
  [/^(?:unknown response|response unknown)\b/,()=>({response:'unknown'})],
  [/^(?:unknown symptoms|symptoms unknown)\b/,()=>({symptoms:'unknown'})],
  [/^(?:reported no symptoms|no symptoms(?: reported)?|without symptoms)\b/,()=>({symptoms:'no'})],
  [/^(?:reported symptoms|symptoms(?: reported)?)\b/,()=>({symptoms:'yes'})],
  [/^(?:unknown adherence|adherence unknown|taking status unknown)\b/,()=>({adherence:'unknown'})],
  [/^(not )?taking (?:the )?(?:medication|medicine)\b/,m=>({adherence:m[1]?'no':'yes'})]
 ]
 tail=tail.replace(/^(?:show(?: me)?|find|select|include|create a cohort of)\s+/,'')
 while(tail){
  const before=tail
  tail=tail.replace(/^(?:(?:patients?|and|with|who|the|on|at(?! least)|were|are|had|whose|all)\b[\s]*|[,:]\s*)+/,'')
  if(!tail&&/^patients?$/.test(before))break
  if(!tail)return fail('Finish the last criterion before drafting.')
  let found=false
  for(const [pattern,convert] of terms){
   const hit=tail.match(pattern)
   if(!hit)continue
   const entry=convert(hit)
   if(Object.keys(entry).some(key=>key in rules))return fail('Use one value per rule and a single follow-up week.')
   Object.assign(rules,entry)
   tail=tail.slice(hit[0].length).trimStart()
   found=true
   break
  }
  if(!found)return fail('One or more criteria are unsupported. Try the formats shown below.')
 }
 if(!Object.keys(rules).length)return fail(example)
 const draft={...base,...rules}
 if(draft.low>draft.high||draft.high>10||draft.low<0)return fail('Use a baseline range from 0 to 10, lowest first.')
 if(draft.min>6)return fail('Use a minimum of 0 to 6 visits.')
 if(draft.week<0||hasOutcome(draft)&&!('week' in rules))return fail('Choose week 2, 4, 6, 8, 10 or 12 for outcome rules.')
 if(!hasOutcome(draft)&&'week' in rules)return fail('Include a response, symptoms or medication-taking rule for this week.')
 return {rules:draft}
}
